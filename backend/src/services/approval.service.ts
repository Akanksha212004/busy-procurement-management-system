import { Prisma } from '../generated/prisma/client';
import type { AuditEventType, RequisitionStatus, UserRole } from '../generated/prisma/client';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import type {
  ApproveRequisitionInput,
  AssignApproverInput,
  BulkApproveInput,
  RejectRequisitionInput,
} from '../schemas/approval.schema';
import { AppError } from '../utils/errors';
import { moneyToNumber } from '../utils/money';
import { detailInclude, lockAndLoad, toPublicRequisition, visibleTo } from './requisition.service';
import type { PublicRequisition } from './requisition.service';
import type { AuthenticatedUser } from './user.service';

/* -------------------------------------------------------------------------- */
/* Shapes                                                                      */
/* -------------------------------------------------------------------------- */

export interface PublicAuditEvent {
  id: string;
  eventType: AuditEventType;
  /** Who did it, as they were at the time (name / role are snapshotted). */
  actor: { id: string; name: string; role: UserRole };
  previousStatus: RequisitionStatus;
  newStatus: RequisitionStatus;
  /** Approval comment, assignment note, or the rejection reason. */
  comment: string | null;
  /** APPROVER_ASSIGNED only. */
  assignedApprover: { id: string; name: string } | null;
  previousAssignedApprover: { id: string; name: string } | null;
  /** Module 6: structured facts about the event (what changed, receipt quantities, dates); null for older events. */
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface EligibleApprover {
  id: string;
  name: string;
  email: string;
  department: string;
  approvalLimit: number;
}

export interface BulkApprovalItemResult {
  id: string;
  success: boolean;
  /** Present when success is true. */
  requisition?: PublicRequisition;
  /** Present when success is false. */
  error?: { code: string; message: string; status: number };
}

export interface BulkApprovalResult {
  total: number;
  succeeded: number;
  failed: number;
  /** One entry per requested id, in the order the ids were sent. */
  results: BulkApprovalItemResult[];
}

const auditInclude = {
  assignedApprover: { select: { id: true, name: true } },
  previousAssignedApprover: { select: { id: true, name: true } },
} satisfies Prisma.RequisitionAuditEventInclude;

type AuditRecord = Prisma.RequisitionAuditEventGetPayload<{ include: typeof auditInclude }>;

function toPublicAuditEvent(event: AuditRecord): PublicAuditEvent {
  return {
    id: event.id,
    eventType: event.eventType,
    actor: { id: event.actorId, name: event.actorName, role: event.actorRole },
    previousStatus: event.previousStatus,
    newStatus: event.newStatus,
    comment: event.comment,
    assignedApprover: event.assignedApprover,
    previousAssignedApprover: event.previousAssignedApprover,
    details: (event.details as Record<string, unknown> | null) ?? null,
    createdAt: event.createdAt.toISOString(),
  };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

const notFound = () => AppError.notFound('REQUISITION_NOT_FOUND', 'Requisition was not found.');

function invalidApprover(code: string, message: string): AppError {
  return AppError.badRequest(code, message, { approverId: [message] });
}

/** Read the approver's CURRENT limit inside the transaction (never trust a value cached on the session). */
async function currentApprovalLimit(tx: Prisma.TransactionClient, userId: string): Promise<Prisma.Decimal> {
  const row = await tx.user.findUnique({ where: { id: userId }, select: { approvalLimit: true, role: true } });
  // Approvers always have a limit (DB CHECK); anything else gets zero, which approves nothing.
  return row?.role === 'APPROVER' && row.approvalLimit ? row.approvalLimit : new Prisma.Decimal(0);
}

/* -------------------------------------------------------------------------- */
/* Approver assignment                                                         */
/* -------------------------------------------------------------------------- */

/**
 * Who may assign (or re-assign): the requester who owns the submitted requisition, or the approver
 * it is currently assigned to (to hand it over). Everyone else who can see it gets 403.
 */
function assertMayAssign(user: AuthenticatedUser, record: { requesterId: string; assignedApproverId: string | null }): void {
  const isOwner = record.requesterId === user.id;
  const isCurrentApprover = user.role === 'APPROVER' && record.assignedApproverId === user.id;
  if (!isOwner && !isCurrentApprover) {
    throw AppError.forbidden(
      'NOT_AUTHORIZED_TO_ASSIGN',
      'Only the requester or the currently assigned approver can assign an approver to this requisition.',
    );
  }
}

export async function assignApprover(
  user: AuthenticatedUser,
  id: string,
  input: AssignApproverInput,
): Promise<PublicRequisition> {
  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);
    assertMayAssign(user, current);

    if (current.status !== 'SUBMITTED') {
      throw AppError.conflict('REQUISITION_NOT_SUBMITTED', 'An approver can only be assigned to a submitted requisition.');
    }

    const approver = await tx.user.findUnique({
      where: { id: input.approverId },
      select: { id: true, role: true, approvalLimit: true },
    });
    if (!approver || approver.role !== 'APPROVER') {
      throw invalidApprover('INVALID_APPROVER', 'The selected user is not an approver.');
    }
    if (approver.id === current.requesterId) {
      throw invalidApprover('INVALID_APPROVER', 'A requester cannot be assigned as the approver of their own requisition.');
    }
    if (!approver.approvalLimit || current.totalAmount.greaterThan(approver.approvalLimit)) {
      throw invalidApprover(
        'APPROVER_LIMIT_INSUFFICIENT',
        "This requisition's total exceeds the selected approver's approval limit.",
      );
    }
    if (current.assignedApproverId === approver.id) {
      throw AppError.conflict('APPROVER_ALREADY_ASSIGNED', 'This approver is already assigned to the requisition.');
    }

    const now = new Date();
    const updated = await tx.requisition.updateMany({
      where: { id, status: 'SUBMITTED' },
      data: { assignedApproverId: approver.id, assignedAt: now },
    });
    if (updated.count !== 1) {
      throw AppError.conflict('REQUISITION_NOT_SUBMITTED', 'The requisition changed while assigning; please retry.');
    }
    await tx.requisitionAuditEvent.create({
      data: {
        requisitionId: id,
        eventType: 'APPROVER_ASSIGNED',
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        previousStatus: 'SUBMITTED',
        newStatus: 'SUBMITTED',
        comment: input.comment,
        assignedApproverId: approver.id,
        previousAssignedApproverId: current.assignedApproverId,
        createdAt: now,
      },
    });

    return toPublicRequisition(await tx.requisition.findUniqueOrThrow({ where: { id }, include: detailInclude }));
  });
}

/** Approvers who could take this requisition right now (role + limit covers the total + not the requester). */
export async function listEligibleApprovers(user: AuthenticatedUser, id: string): Promise<EligibleApprover[]> {
  const record = await prisma.requisition.findFirst({ where: { AND: [{ id }, visibleTo(user)] } });
  if (!record) throw notFound();
  assertMayAssign(user, record);
  if (record.status !== 'SUBMITTED') {
    throw AppError.conflict('REQUISITION_NOT_SUBMITTED', 'Approvers can only be assigned to a submitted requisition.');
  }
  const approvers = await prisma.user.findMany({
    where: {
      role: 'APPROVER',
      id: { not: record.requesterId },
      approvalLimit: { gte: record.totalAmount },
    },
    select: { id: true, name: true, email: true, department: true, approvalLimit: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  });
  return approvers.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    department: a.department,
    approvalLimit: moneyToNumber(a.approvalLimit ?? new Prisma.Decimal(0)),
  }));
}

/* -------------------------------------------------------------------------- */
/* Approve / reject                                                            */
/* -------------------------------------------------------------------------- */

type Decision = { kind: 'APPROVE'; comment: string | null } | { kind: 'REJECT'; reason: string };

/**
 * The single place where a decision is made, so approve, reject and bulk approve cannot drift apart.
 * Check order (most specific authorization failure first):
 *   visibility (404) -> not your own requisition (403) -> assigned to you (403)
 *   -> still SUBMITTED (409) -> (approve only) within your approval limit (403).
 */
async function decide(user: AuthenticatedUser, id: string, decision: Decision): Promise<PublicRequisition> {
  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);

    if (current.requesterId === user.id) {
      throw AppError.forbidden('SELF_APPROVAL_FORBIDDEN', 'You cannot approve or reject your own requisition.');
    }
    if (current.assignedApproverId !== user.id) {
      throw AppError.forbidden('NOT_ASSIGNED_APPROVER', 'Only the approver assigned to this requisition can approve or reject it.');
    }
    if (current.status !== 'SUBMITTED') {
      throw AppError.conflict('REQUISITION_NOT_SUBMITTED', 'Only submitted requisitions can be approved or rejected.');
    }
    // The limit caps what an approver may APPROVE. Rejecting is always allowed (it can only stop spend),
    // so an approver is never forced to leave a bad requisition they cannot approve sitting in their queue.
    if (decision.kind === 'APPROVE') {
      const limit = await currentApprovalLimit(tx, user.id);
      if (current.totalAmount.greaterThan(limit)) {
        throw AppError.forbidden(
          'APPROVAL_LIMIT_EXCEEDED',
          "This requisition's total exceeds your approval limit. Ask the requester to assign an approver with a higher limit.",
        );
      }
    }

    const newStatus: RequisitionStatus = decision.kind === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const comment = decision.kind === 'APPROVE' ? decision.comment : decision.reason;
    const now = new Date();

    // Guarded write: only succeeds if the row is STILL submitted and STILL assigned to this approver.
    const updated = await tx.requisition.updateMany({
      where: { id, status: 'SUBMITTED', assignedApproverId: user.id },
      data: { status: newStatus, decidedAt: now, decidedById: user.id, decisionComment: comment },
    });
    if (updated.count !== 1) {
      throw AppError.conflict('CONCURRENT_MODIFICATION', 'The requisition was changed by someone else. Reload and try again.');
    }
    await tx.requisitionAuditEvent.create({
      data: {
        requisitionId: id,
        eventType: newStatus,
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        previousStatus: 'SUBMITTED',
        newStatus,
        comment,
        createdAt: now,
      },
    });

    return toPublicRequisition(await tx.requisition.findUniqueOrThrow({ where: { id }, include: detailInclude }));
  });
}

export function approveRequisition(user: AuthenticatedUser, id: string, input: ApproveRequisitionInput): Promise<PublicRequisition> {
  return decide(user, id, { kind: 'APPROVE', comment: input.comment });
}

export function rejectRequisition(user: AuthenticatedUser, id: string, input: RejectRequisitionInput): Promise<PublicRequisition> {
  return decide(user, id, { kind: 'REJECT', reason: input.reason });
}

/**
 * Bulk approval. Every id is processed independently in its OWN transaction, one after another:
 * a failure rolls back only that id and never affects the others, and the response always has
 * exactly one explicit success / failure entry per requested id.
 */
export async function bulkApprove(user: AuthenticatedUser, input: BulkApproveInput): Promise<BulkApprovalResult> {
  const results: BulkApprovalItemResult[] = [];
  for (const id of input.ids) {
    try {
      const requisition = await decide(user, id, { kind: 'APPROVE', comment: input.comment });
      results.push({ id, success: true, requisition });
    } catch (error) {
      if (error instanceof AppError) {
        results.push({ id, success: false, error: { code: error.code, message: error.message, status: error.status } });
      } else {
        // Unexpected: report THIS id as failed (never as success) and keep going with the rest.
        logger.error({ err: error, requisitionId: id }, 'bulk approval item failed unexpectedly');
        results.push({
          id,
          success: false,
          error: { code: 'INTERNAL_ERROR', message: 'This requisition could not be processed.', status: 500 },
        });
      }
    }
  }
  const succeeded = results.filter((r) => r.success).length;
  return { total: results.length, succeeded, failed: results.length - succeeded, results };
}

/* -------------------------------------------------------------------------- */
/* History                                                                     */
/* -------------------------------------------------------------------------- */

/** Full audit trail, oldest first. Visible to anyone who can see the requisition itself. */
export async function getHistory(user: AuthenticatedUser, id: string): Promise<{ items: PublicAuditEvent[] }> {
  const record = await prisma.requisition.findFirst({ where: { AND: [{ id }, visibleTo(user)] }, select: { id: true } });
  if (!record) throw notFound();
  const events = await prisma.requisitionAuditEvent.findMany({
    where: { requisitionId: id },
    include: auditInclude,
    orderBy: [{ createdAt: 'asc' }, { seq: 'asc' }],
  });
  return { items: events.map(toPublicAuditEvent) };
}
