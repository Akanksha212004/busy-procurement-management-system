import { prisma } from '../lib/prisma';
import type { OrderRequisitionInput } from '../schemas/receiving.schema';
import { AppError } from '../utils/errors';
import { dateOnly, detailInclude, lockAndLoad, toPublicRequisition, todayUtc } from './requisition.service';
import type { PublicRequisition } from './requisition.service';
import type { AuthenticatedUser } from './user.service';

/**
 * APPROVED -> ORDERED (Module 4). The route already requires the APPROVER role; everything that
 * depends on the stored record is decided here, inside one transaction holding the requisition's row lock:
 *   visibility (404) -> already ordered / received (409) -> not APPROVED (409) -> guarded write.
 * The guarded UPDATE (`WHERE status = 'APPROVED'`) is a second line of defence, so two simultaneous
 * order requests can never both succeed and never write two audit events.
 */
export async function orderRequisition(
  user: AuthenticatedUser,
  id: string,
  input: OrderRequisitionInput,
): Promise<PublicRequisition> {
  if (input.expectedDeliveryDate && input.expectedDeliveryDate < todayUtc()) {
    throw AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', {
      expectedDeliveryDate: ['Expected delivery date cannot be in the past.'],
    });
  }

  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);

    if (current.status === 'ORDERED' || current.status === 'RECEIVED') {
      throw AppError.conflict('REQUISITION_ALREADY_ORDERED', 'This requisition has already been ordered.');
    }
    if (current.status !== 'APPROVED') {
      throw AppError.conflict('REQUISITION_NOT_APPROVED', 'Only approved requisitions can be ordered.');
    }

    const now = new Date();
    const updated = await tx.requisition.updateMany({
      where: { id, status: 'APPROVED' },
      data: {
        status: 'ORDERED',
        orderedAt: now,
        orderedById: user.id,
        purchaseOrderNumber: input.purchaseOrderNumber,
        expectedDeliveryDate: input.expectedDeliveryDate ? dateOnly(input.expectedDeliveryDate) : null,
        orderNotes: input.notes,
      },
    });
    if (updated.count !== 1) {
      throw AppError.conflict('CONCURRENT_MODIFICATION', 'The requisition was changed by someone else. Reload and try again.');
    }
    await tx.requisitionAuditEvent.create({
      data: {
        requisitionId: id,
        eventType: 'ORDERED',
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        previousStatus: 'APPROVED',
        newStatus: 'ORDERED',
        comment: input.notes,
        createdAt: now,
      },
    });

    return toPublicRequisition(await tx.requisition.findUniqueOrThrow({ where: { id }, include: detailInclude }));
  });
}
