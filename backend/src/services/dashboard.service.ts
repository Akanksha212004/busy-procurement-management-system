import { Prisma } from '../generated/prisma/client';
import type { RequisitionStatus } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/errors';
import { moneyToNumber } from '../utils/money';
import { countDueSoon, getCommitmentTotals } from './commitment.service';
import type { CommitmentTotals } from './commitment.service';
import { ALL_STATUSES } from './analytics.service';
import { formatRequisitionNumber, summaryInclude, toPublicRequisition, todayUtc, visibleTo } from './requisition.service';
import type { PublicRequisition } from './requisition.service';
import type { AuthenticatedUser } from './user.service';

/**
 * Role-specific dashboards. Every figure is a live database query limited to what the caller may see; the role
 * is checked here as well as on the route, so a service call can never return the wrong dashboard.
 */

const RECENT_LIMIT = 5;
const DECISION_WINDOW_DAYS = 30;
const DUE_SOON_DAYS = 7;

interface CountAmount {
  count: number;
  amount: number;
}

export type StatusSummary = Record<RequisitionStatus, CountAmount>;

async function statusSummary(where: Prisma.RequisitionWhereInput): Promise<{ byStatus: StatusSummary; total: number }> {
  const groups = await prisma.requisition.groupBy({ by: ['status'], where, _count: { _all: true }, _sum: { totalAmount: true } });
  const byStatus = Object.fromEntries(ALL_STATUSES.map((s) => [s, { count: 0, amount: 0 }])) as StatusSummary;
  let total = 0;
  for (const group of groups) {
    byStatus[group.status] = { count: group._count._all, amount: moneyToNumber(group._sum.totalAmount ?? new Prisma.Decimal(0)) };
    total += group._count._all;
  }
  return { byStatus, total };
}

const ZERO_AMOUNT = new Prisma.Decimal(0);

async function sumAndCount(where: Prisma.RequisitionWhereInput): Promise<CountAmount> {
  const agg = await prisma.requisition.aggregate({ where, _count: { _all: true }, _sum: { totalAmount: true } });
  return { count: agg._count._all, amount: moneyToNumber(agg._sum.totalAmount ?? ZERO_AMOUNT) };
}

interface CommitmentOverview {
  open: CommitmentTotals;
  overdue: CommitmentTotals;
  dueWithin7Days: number;
}

async function commitmentOverview(user: AuthenticatedUser, today: string): Promise<CommitmentOverview> {
  const [open, overdue, dueWithin7Days] = await Promise.all([
    getCommitmentTotals(user),
    getCommitmentTotals(user, { overdueBefore: today }),
    countDueSoon(user, DUE_SOON_DAYS, today),
  ]);
  return { open, overdue, dueWithin7Days };
}

/* -------------------------------------------------------------------------- */
/* Requester                                                                   */
/* -------------------------------------------------------------------------- */

export interface RequesterDashboard {
  role: 'REQUESTER';
  generatedAt: string;
  /** My non-archived requisitions. */
  totals: { requisitions: number; archived: number };
  /** Count and value per status; always has every status. */
  byStatus: StatusSummary;
  /** Open (ORDERED) commitments: what I am still waiting to receive. */
  commitments: CommitmentOverview;
  /** Most recently changed requisitions of mine. */
  recent: PublicRequisition[];
  /** My latest rejections, with the approver's reason. */
  recentRejections: Array<{ id: string; requisitionNumber: string; title: string; decidedAt: string | null; reason: string | null }>;
}

export async function getRequesterDashboard(user: AuthenticatedUser, now: Date = new Date()): Promise<RequesterDashboard> {
  if (user.role !== 'REQUESTER') throw AppError.forbidden('FORBIDDEN', 'This action requires the REQUESTER role.');
  const today = todayUtc();
  const mine: Prisma.RequisitionWhereInput = { requesterId: user.id };
  const active: Prisma.RequisitionWhereInput = { ...mine, archivedAt: null };

  const [summary, archived, commitments, recent, rejections] = await Promise.all([
    statusSummary(active),
    prisma.requisition.count({ where: { ...mine, archivedAt: { not: null } } }),
    commitmentOverview(user, today),
    prisma.requisition.findMany({ where: active, include: summaryInclude, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], take: RECENT_LIMIT }),
    prisma.requisition.findMany({
      where: { ...active, status: 'REJECTED' },
      select: { id: true, number: true, title: true, decidedAt: true, decisionComment: true },
      orderBy: [{ decidedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
      take: RECENT_LIMIT,
    }),
  ]);

  return {
    role: 'REQUESTER',
    generatedAt: now.toISOString(),
    totals: { requisitions: summary.total, archived },
    byStatus: summary.byStatus,
    commitments,
    recent: recent.map(toPublicRequisition),
    recentRejections: rejections.map((r) => ({
      id: r.id,
      requisitionNumber: formatRequisitionNumber(r.number),
      title: r.title,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      reason: r.decisionComment,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* Approver                                                                    */
/* -------------------------------------------------------------------------- */

export interface ApproverDashboard {
  role: 'APPROVER';
  generatedAt: string;
  approvalLimit: number;
  /** Work waiting for a decision. */
  queue: {
    /** SUBMITTED and assigned to me. */
    assignedToMe: CountAmount;
    /** Of those, how many are above my approval limit (I cannot approve them). */
    overMyLimit: number;
    /** SUBMITTED with nobody assigned yet. */
    unassigned: CountAmount;
    /** Oldest submissions assigned to me, first in line. */
    oldestAssigned: PublicRequisition[];
  };
  /** My decisions from the audit trail. */
  decisions: {
    allTime: { approved: number; rejected: number };
    last30Days: { approved: number; rejected: number };
    recent: Array<{
      id: string;
      eventType: 'APPROVED' | 'REJECTED';
      decidedAt: string;
      requisition: { id: string; requisitionNumber: string; title: string; totalAmount: number };
    }>;
  };
  /** Everything I can see (non-draft requisitions, plus my own), non-archived. */
  pipeline: { total: number; byStatus: StatusSummary; awaitingOrder: CountAmount };
  commitments: CommitmentOverview;
}

export async function getApproverDashboard(user: AuthenticatedUser, now: Date = new Date()): Promise<ApproverDashboard> {
  if (user.role !== 'APPROVER' || user.approvalLimit === null) {
    throw AppError.forbidden('FORBIDDEN', 'This action requires the APPROVER role.');
  }
  const today = todayUtc();
  const visibleActive: Prisma.RequisitionWhereInput = { AND: [visibleTo(user), { archivedAt: null }] };
  const myQueue: Prisma.RequisitionWhereInput = { status: 'SUBMITTED', archivedAt: null, assignedApproverId: user.id };
  const windowStart = new Date(now.getTime() - DECISION_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const myDecisionTypes = { actorId: user.id, eventType: { in: ['APPROVED', 'REJECTED'] as Array<'APPROVED' | 'REJECTED'> } };

  const [pipeline, assigned, overLimit, unassigned, oldest, allTime, recentWindow, recentEvents, commitments] = await Promise.all([
    statusSummary(visibleActive),
    sumAndCount(myQueue),
    prisma.requisition.count({ where: { ...myQueue, totalAmount: { gt: user.approvalLimit } } }),
    sumAndCount({ status: 'SUBMITTED', archivedAt: null, assignedApproverId: null }),
    prisma.requisition.findMany({
      where: myQueue,
      include: summaryInclude,
      orderBy: [{ submittedAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      take: RECENT_LIMIT,
    }),
    prisma.requisitionAuditEvent.groupBy({ by: ['eventType'], where: myDecisionTypes, _count: { _all: true } }),
    prisma.requisitionAuditEvent.groupBy({
      by: ['eventType'],
      where: { ...myDecisionTypes, createdAt: { gte: windowStart } },
      _count: { _all: true },
    }),
    prisma.requisitionAuditEvent.findMany({
      where: myDecisionTypes,
      select: {
        id: true,
        eventType: true,
        createdAt: true,
        requisition: { select: { id: true, number: true, title: true, totalAmount: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: RECENT_LIMIT,
    }),
    commitmentOverview(user, today),
  ]);

  const tally = (groups: Array<{ eventType: string; _count: { _all: number } }>) => ({
    approved: groups.find((g) => g.eventType === 'APPROVED')?._count._all ?? 0,
    rejected: groups.find((g) => g.eventType === 'REJECTED')?._count._all ?? 0,
  });

  return {
    role: 'APPROVER',
    generatedAt: now.toISOString(),
    approvalLimit: moneyToNumber(user.approvalLimit),
    queue: {
      assignedToMe: assigned,
      overMyLimit: overLimit,
      unassigned,
      oldestAssigned: oldest.map(toPublicRequisition),
    },
    decisions: {
      allTime: tally(allTime),
      last30Days: tally(recentWindow),
      recent: recentEvents.map((e) => ({
        id: e.id,
        eventType: e.eventType as 'APPROVED' | 'REJECTED',
        decidedAt: e.createdAt.toISOString(),
        requisition: {
          id: e.requisition.id,
          requisitionNumber: formatRequisitionNumber(e.requisition.number),
          title: e.requisition.title,
          totalAmount: moneyToNumber(e.requisition.totalAmount),
        },
      })),
    },
    pipeline: { total: pipeline.total, byStatus: pipeline.byStatus, awaitingOrder: pipeline.byStatus.APPROVED },
    commitments,
  };
}
