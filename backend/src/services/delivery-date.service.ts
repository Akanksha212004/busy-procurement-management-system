import { prisma } from '../lib/prisma';
import type { ChangeDeliveryDatesInput } from '../schemas/alert.schema';
import { currentDateUtc } from '../utils/clock';
import { AppError } from '../utils/errors';
import { appendAuditEvent } from './audit.service';
import { dateOnly, detailInclude, lockAndLoad, toPublicRequisition } from './requisition.service';
import type { PublicRequisition } from './requisition.service';
import type { AuthenticatedUser } from './user.service';

const iso = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

/**
 * Change the needed-by and/or expected delivery date of an ORDERED requisition (Module 6). Until now these
 * dates could only change while the requisition was a draft, which would make "alert reappears after the
 * date changes" impossible. Rules, all enforced here inside one transaction holding the requisition's row lock:
 *   visibility (404) -> per-field ownership (403) -> status ORDERED (409) -> no date moved into the past (400).
 *   - neededBy is the requester's need: only the requester who owns the requisition may change it;
 *   - expectedDeliveryDate is the vendor's promise: only the approver who placed the order may change it.
 * A date that is sent but equal to the stored one is not a change; if nothing changes, nothing is written
 * (no audit event, no alert reset). A real change writes one DELIVERY_DATE_CHANGED event; the database trigger
 * moves `due_date_revision` forward in the same statement, which re-arms any dismissed alert.
 */
export async function changeDeliveryDates(
  user: AuthenticatedUser,
  id: string,
  input: ChangeDeliveryDatesInput,
): Promise<PublicRequisition> {
  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);

    if (input.neededBy !== undefined && current.requesterId !== user.id) {
      throw AppError.forbidden('NOT_REQUISITION_OWNER', 'Only the requester who created this requisition can change its needed-by date.');
    }
    if (input.expectedDeliveryDate !== undefined && !(user.role === 'APPROVER' && current.orderedById === user.id)) {
      throw AppError.forbidden(
        'NOT_AUTHORIZED_TO_CHANGE_DELIVERY_DATE',
        'Only the approver who placed the order can change the expected delivery date.',
      );
    }
    if (current.status === 'RECEIVED') {
      throw AppError.conflict('REQUISITION_ALREADY_RECEIVED', 'This requisition has already been fully received.');
    }
    if (current.status !== 'ORDERED') {
      throw AppError.conflict('REQUISITION_NOT_ORDERED', 'Delivery dates can only be changed on an ordered requisition.');
    }

    const today = currentDateUtc();
    const changes: Record<string, { from: string | null; to: string | null }> = {};
    const problems: Record<string, string[]> = {};
    const consider = (field: 'neededBy' | 'expectedDeliveryDate', next: string | null | undefined, label: string) => {
      if (next === undefined) return;
      const stored = iso(current[field]);
      if (next === stored) return;
      if (next !== null && next < today) problems[field] = [`${label} cannot be in the past.`];
      else changes[field] = { from: stored, to: next };
    };
    consider('neededBy', input.neededBy, 'Needed-by date');
    consider('expectedDeliveryDate', input.expectedDeliveryDate, 'Expected delivery date');
    if (Object.keys(problems).length > 0) {
      throw AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', problems);
    }
    if (Object.keys(changes).length === 0) {
      return toPublicRequisition(current); // nothing to change: no write, no event
    }

    const now = new Date(); // event time is always the real time; only the "today" rule uses the injectable clock
    // Guarded write: still ORDERED. The trigger bumps due_date_revision because a date really changed.
    const updated = await tx.requisition.updateMany({
      where: { id, status: 'ORDERED' },
      data: {
        ...(changes['neededBy'] ? { neededBy: changes['neededBy'].to ? dateOnly(changes['neededBy'].to) : null } : {}),
        ...(changes['expectedDeliveryDate']
          ? { expectedDeliveryDate: changes['expectedDeliveryDate'].to ? dateOnly(changes['expectedDeliveryDate'].to) : null }
          : {}),
      },
    });
    if (updated.count !== 1) {
      throw AppError.conflict('CONCURRENT_MODIFICATION', 'The requisition was changed by someone else. Reload and try again.');
    }
    await appendAuditEvent(tx, user, {
      requisitionId: id,
      eventType: 'DELIVERY_DATE_CHANGED',
      previousStatus: 'ORDERED',
      newStatus: 'ORDERED',
      comment: input.comment,
      details: { changedFields: Object.keys(changes), changes },
      createdAt: now,
    });
    return toPublicRequisition(await tx.requisition.findUniqueOrThrow({ where: { id }, include: detailInclude }));
  });
}
