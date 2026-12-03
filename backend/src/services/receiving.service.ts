import { Prisma } from '../generated/prisma/client';
import type { UserRole } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import type { ReceiveRequisitionInput } from '../schemas/receiving.schema';
import { AppError } from '../utils/errors';
import { moneyToNumber } from '../utils/money';
import { appendAuditEvent } from './audit.service';
import { detailInclude, lockAndLoad, toPublicRequisition, visibleTo } from './requisition.service';
import type { PublicRequisition } from './requisition.service';
import type { AuthenticatedUser } from './user.service';

/* -------------------------------------------------------------------------- */
/* Shapes                                                                      */
/* -------------------------------------------------------------------------- */

export interface PublicReceiptLine {
  id: string;
  lineItem: { id: string; lineNumber: number; itemName: string; unit: string };
  /** Quantity of this line item that arrived in this delivery (always > 0). */
  quantity: number;
  comment: string | null;
}

export interface PublicReceipt {
  id: string;
  /** When the goods arrived (as reported by the receiver). */
  receivedAt: string;
  /** When the record was written (server clock). Records are never edited or deleted. */
  recordedAt: string;
  /** Who recorded it, as they were at the time (name / role are snapshotted). */
  receivedBy: { id: string; name: string; role: UserRole };
  comment: string | null;
  lines: PublicReceiptLine[];
}

export type LineReceivingStatus = 'NOT_RECEIVED' | 'PARTIALLY_RECEIVED' | 'FULLY_RECEIVED';

export interface LineReceivingProgress {
  lineItemId: string;
  lineNumber: number;
  itemName: string;
  unit: string;
  /** The line item's quantity. */
  orderedQuantity: number;
  receivedQuantity: number;
  outstandingQuantity: number;
  status: LineReceivingStatus;
}

export interface ReceivingHistory {
  requisitionStatus: PublicRequisition['status'];
  /** Every delivery, oldest first. */
  items: PublicReceipt[];
  progress: { isFullyReceived: boolean; lines: LineReceivingProgress[] };
}

const receiptInclude = {
  lines: {
    orderBy: { lineItem: { lineNumber: 'asc' } },
    include: { lineItem: { select: { id: true, lineNumber: true, itemName: true, unit: true } } },
  },
} satisfies Prisma.RequisitionReceiptInclude;

type ReceiptRecord = Prisma.RequisitionReceiptGetPayload<{ include: typeof receiptInclude }>;

function toPublicReceipt(receipt: ReceiptRecord): PublicReceipt {
  return {
    id: receipt.id,
    receivedAt: receipt.receivedAt.toISOString(),
    recordedAt: receipt.createdAt.toISOString(),
    receivedBy: { id: receipt.receivedById, name: receipt.receiverName, role: receipt.receiverRole },
    comment: receipt.comment,
    lines: receipt.lines.map((line) => ({
      id: line.id,
      lineItem: line.lineItem,
      quantity: moneyToNumber(line.quantity),
      comment: line.comment,
    })),
  };
}

function lineStatus(ordered: Prisma.Decimal, received: Prisma.Decimal): LineReceivingStatus {
  if (received.isZero()) return 'NOT_RECEIVED';
  return received.greaterThanOrEqualTo(ordered) ? 'FULLY_RECEIVED' : 'PARTIALLY_RECEIVED';
}

/* -------------------------------------------------------------------------- */
/* Authorization                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Who may record a delivery: the requester who owns the requisition (they are expecting the goods),
 * or the approver who placed the order. Everyone else who can see the requisition gets 403;
 * anyone who cannot see it gets 404 from lockAndLoad (ids cannot be probed).
 * This is the single place to relax or tighten the rule.
 */
function assertMayReceive(user: AuthenticatedUser, record: { requesterId: string; orderedById: string | null }): void {
  const isOwner = record.requesterId === user.id;
  const isOrderer = user.role === 'APPROVER' && record.orderedById === user.id;
  if (!isOwner && !isOrderer) {
    throw AppError.forbidden(
      'NOT_AUTHORIZED_TO_RECEIVE',
      'Only the requester who owns this requisition or the approver who placed the order can record receiving.',
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Record a delivery                                                           */
/* -------------------------------------------------------------------------- */

/** Allowed clock skew between a client's "now" and the server's. */
const FUTURE_TOLERANCE_MS = 60_000;

/**
 * Records one delivery against an ORDERED requisition, atomically:
 *   1. the requisition row is locked (`FOR UPDATE`), so receipts for the same requisition are serialised;
 *   2. authorization, status, duplicate-key and quantity rules are checked against the CURRENT stored state;
 *   3. an append-only receipt + receipt lines are written;
 *   4. each line's running total is advanced with a guarded UPDATE (`received + qty <= ordered`),
 *      backed by a CHECK constraint, so over-receiving is impossible even if a check above were bypassed;
 *   5. when every line is fully received the requisition moves ORDERED -> RECEIVED (with an audit event).
 * Any failure rolls the whole delivery back: there are never half-recorded deliveries.
 */
export async function receiveRequisition(
  user: AuthenticatedUser,
  id: string,
  input: ReceiveRequisitionInput,
): Promise<{ receipt: PublicReceipt; requisition: PublicRequisition }> {
  const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
  if (receivedAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) {
    throw AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', {
      receivedAt: ['Received date cannot be in the future.'],
    });
  }

  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);
    assertMayReceive(user, current);

    if (input.idempotencyKey) {
      const existing = await tx.requisitionReceipt.findUnique({
        where: { requisitionId_idempotencyKey: { requisitionId: id, idempotencyKey: input.idempotencyKey } },
        select: { id: true },
      });
      if (existing) {
        throw AppError.conflict('DUPLICATE_RECEIPT', 'This delivery has already been recorded (same idempotencyKey).');
      }
    }

    if (current.status === 'RECEIVED') {
      throw AppError.conflict('REQUISITION_ALREADY_RECEIVED', 'This requisition has already been fully received.');
    }
    if (current.status !== 'ORDERED') {
      throw AppError.conflict('REQUISITION_NOT_ORDERED', 'A requisition must be ORDERED before anything can be received.');
    }
    if (current.orderedAt && receivedAt.getTime() < current.orderedAt.getTime()) {
      throw AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', {
        receivedAt: ['Received date cannot be before the order date.'],
      });
    }

    // Every line must belong to THIS requisition, and no quantity may exceed what is still outstanding.
    const lines = new Map(current.lineItems.map((line) => [line.id, line]));
    const unknown: Record<string, string[]> = {};
    const excess: Record<string, string[]> = {};
    const planned = input.items.map((item, index) => {
      const line = lines.get(item.lineItemId);
      if (!line) {
        unknown[`items.${index}.lineItemId`] = ['This line item does not belong to the requisition.'];
        return null;
      }
      const quantity = new Prisma.Decimal(item.quantity);
      const outstanding = line.quantity.minus(line.receivedQuantity);
      if (quantity.greaterThan(outstanding)) {
        excess[`items.${index}.quantity`] = [
          outstanding.isZero()
            ? `Line ${line.lineNumber} (${line.itemName}) has already been fully received.`
            : `Only ${outstanding.toString()} ${line.unit} of line ${line.lineNumber} (${line.itemName}) is outstanding ` +
              `(ordered ${line.quantity.toString()}, already received ${line.receivedQuantity.toString()}).`,
        ];
      }
      return { line, quantity, comment: item.comment };
    });
    if (Object.keys(unknown).length > 0) {
      throw AppError.badRequest('INVALID_LINE_ITEM', 'One or more line items do not belong to this requisition.', unknown);
    }
    if (Object.keys(excess).length > 0) {
      throw new AppError(409, 'RECEIVED_QUANTITY_EXCEEDS_ORDERED', 'Received quantity cannot exceed the ordered quantity.', excess);
    }

    const receipt = await tx.requisitionReceipt.create({
      data: {
        requisitionId: id,
        receivedById: user.id,
        receiverName: user.name,
        receiverRole: user.role,
        receivedAt,
        comment: input.comment,
        idempotencyKey: input.idempotencyKey ?? null,
      },
    });

    for (const entry of planned) {
      if (!entry) continue; // unreachable: unknown ids threw above (keeps the type narrow)
      await tx.requisitionReceiptLine.create({
        data: {
          receiptId: receipt.id,
          requisitionId: id,
          lineItemId: entry.line.id,
          quantity: entry.quantity,
          comment: entry.comment,
        },
      });
      // Guarded increment: only applies while received + qty <= ordered. The CHECK constraint on the
      // column is the final backstop behind this.
      const advanced = await tx.$executeRaw(Prisma.sql`
        UPDATE "requisition_line_items"
        SET "received_quantity" = "received_quantity" + ${entry.quantity.toString()}::numeric,
            "updated_at" = CURRENT_TIMESTAMP
        WHERE "id" = ${entry.line.id}::uuid
          AND "requisition_id" = ${id}::uuid
          AND "received_quantity" + ${entry.quantity.toString()}::numeric <= "quantity"`);
      if (advanced !== 1) {
        throw new AppError(409, 'RECEIVED_QUANTITY_EXCEEDS_ORDERED', 'Received quantity cannot exceed the ordered quantity.', {
          [`items.${input.items.findIndex((i) => i.lineItemId === entry.line.id)}.quantity`]: [
            'This quantity is no longer outstanding. Reload and try again.',
          ],
        });
      }
    }

    // Automatic completion: RECEIVED only when EVERY line is fully received.
    const after = await tx.requisitionLineItem.findMany({ where: { requisitionId: id }, select: { quantity: true, receivedQuantity: true } });
    const complete = after.length > 0 && after.every((line) => line.receivedQuantity.equals(line.quantity));

    // Permanent timeline entry for THIS delivery: RECEIVED when it completed the order, otherwise
    // PARTIALLY_RECEIVED. Same transaction as the receipt, so a delivery is never recorded without its event.
    const now = new Date();
    const details = {
      receiptId: receipt.id,
      receivedAt: receivedAt.toISOString(),
      lines: planned.flatMap((entry) =>
        entry
          ? [
              {
                lineItemId: entry.line.id,
                lineNumber: entry.line.lineNumber,
                itemName: entry.line.itemName,
                quantity: moneyToNumber(entry.quantity),
                outstandingAfter: moneyToNumber(entry.line.quantity.minus(entry.line.receivedQuantity).minus(entry.quantity)),
              },
            ]
          : [],
      ),
    };
    if (complete) {
      const moved = await tx.requisition.updateMany({
        where: { id, status: 'ORDERED' },
        data: { status: 'RECEIVED', receivedAt: now },
      });
      if (moved.count !== 1) {
        throw AppError.conflict('CONCURRENT_MODIFICATION', 'The requisition was changed by someone else. Reload and try again.');
      }
      await appendAuditEvent(tx, user, {
        requisitionId: id,
        eventType: 'RECEIVED',
        previousStatus: 'ORDERED',
        newStatus: 'RECEIVED',
        comment: input.comment,
        details,
        createdAt: now,
      });
    } else {
      await appendAuditEvent(tx, user, {
        requisitionId: id,
        eventType: 'PARTIALLY_RECEIVED',
        previousStatus: 'ORDERED',
        newStatus: 'ORDERED',
        comment: input.comment,
        details,
        createdAt: now,
      });
    }

    const saved = await tx.requisitionReceipt.findUniqueOrThrow({ where: { id: receipt.id }, include: receiptInclude });
    const requisition = await tx.requisition.findUniqueOrThrow({ where: { id }, include: detailInclude });
    return { receipt: toPublicReceipt(saved), requisition: toPublicRequisition(requisition) };
  });
}

/* -------------------------------------------------------------------------- */
/* History                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Every delivery ever recorded (oldest first) plus the current per-line progress. Visible to anyone
 * who can see the requisition itself. Reads one consistent snapshot.
 */
export async function getReceivingHistory(user: AuthenticatedUser, id: string): Promise<ReceivingHistory> {
  return prisma.$transaction(
    async (tx) => {
      const record = await tx.requisition.findFirst({
        where: { AND: [{ id }, visibleTo(user)] },
        select: { status: true, lineItems: { orderBy: { lineNumber: 'asc' } } },
      });
      if (!record) throw AppError.notFound('REQUISITION_NOT_FOUND', 'Requisition was not found.');

      const receipts = await tx.requisitionReceipt.findMany({
        where: { requisitionId: id },
        include: receiptInclude,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });

      const lines = record.lineItems.map<LineReceivingProgress>((line) => ({
        lineItemId: line.id,
        lineNumber: line.lineNumber,
        itemName: line.itemName,
        unit: line.unit,
        orderedQuantity: moneyToNumber(line.quantity),
        receivedQuantity: moneyToNumber(line.receivedQuantity),
        outstandingQuantity: moneyToNumber(line.quantity.minus(line.receivedQuantity)),
        status: lineStatus(line.quantity, line.receivedQuantity),
      }));
      return {
        requisitionStatus: record.status,
        items: receipts.map(toPublicReceipt),
        progress: { isFullyReceived: lines.length > 0 && lines.every((l) => l.status === 'FULLY_RECEIVED'), lines },
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}
