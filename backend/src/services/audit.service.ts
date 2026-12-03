import type { Prisma } from '../generated/prisma/client';
import type { AuditEventType, RequisitionStatus, UserRole } from '../generated/prisma/client';

/** The caller as it is snapshotted into an audit event. */
export interface AuditActor {
  id: string;
  name: string;
  role: UserRole;
}

export interface AuditEventInput {
  requisitionId: string;
  eventType: AuditEventType;
  previousStatus: RequisitionStatus;
  newStatus: RequisitionStatus;
  comment?: string | null;
  /** Structured facts (what changed, which receipt, which dates). Always a JSON object. */
  details?: Prisma.InputJsonObject;
  /** One timestamp per transaction: pass the same Date that was written to the requisition. */
  createdAt: Date;
}

/**
 * Appends one permanent audit event INSIDE the caller's transaction, so the event and the change it
 * describes commit or roll back together. The table is append-only (database trigger), so there is no
 * update / delete counterpart. Module 3/4 events are still written inline by their services; everything
 * added in Module 6 goes through here.
 */
export function appendAuditEvent(tx: Prisma.TransactionClient, actor: AuditActor, input: AuditEventInput) {
  return tx.requisitionAuditEvent.create({
    data: {
      requisitionId: input.requisitionId,
      eventType: input.eventType,
      actorId: actor.id,
      actorName: actor.name,
      actorRole: actor.role,
      previousStatus: input.previousStatus,
      newStatus: input.newStatus,
      comment: input.comment ?? null,
      ...(input.details ? { details: input.details } : {}),
      createdAt: input.createdAt,
    },
  });
}
