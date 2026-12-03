import { z } from 'zod';
import { quantityField } from './requisition.schema';

const optionalText = (label: string, max: number) =>
  z
    .string({ error: `${label} must be text.` })
    .trim()
    .max(max, `${label} must be ${max} characters or fewer.`)
    .nullish()
    .transform((value) => (value ? value : null));

/** Calendar date YYYY-MM-DD (real calendar dates only). */
const expectedDeliveryField = z.iso.date({ error: 'Expected delivery date must be a date in YYYY-MM-DD format.' });

/**
 * Mark an APPROVED requisition as ORDERED. Everything is optional; the order date and the user who
 * ordered are server-owned (strictObject: sending them is a 400 rather than silently ignored).
 */
export const orderRequisitionSchema = z.strictObject({
  purchaseOrderNumber: optionalText('Purchase order number', 100),
  expectedDeliveryDate: expectedDeliveryField.nullish().transform((value) => value ?? null),
  notes: optionalText('Order notes', 1000),
});

export const MAX_RECEIPT_LINES = 100;

const receiptLineSchema = z.strictObject({
  lineItemId: z.uuid({ error: 'lineItemId must be a valid UUID.' }),
  /** Positive exact decimal (up to 9 whole digits and 3 decimals), same rules as a line item quantity. */
  quantity: quantityField,
  comment: optionalText('Comment', 500),
});

/**
 * Record one delivery: the quantities that arrived for one or more line items.
 * `receivedAt` defaults to "now" on the server; the receiver is always the caller.
 */
export const receiveRequisitionSchema = z.strictObject({
  items: z
    .array(receiptLineSchema, { error: 'items must be a list of received line items.' })
    .min(1, 'Provide at least one received line item.')
    .max(MAX_RECEIPT_LINES, `A delivery can have at most ${MAX_RECEIPT_LINES} line items.`)
    .refine((items) => new Set(items.map((item) => item.lineItemId.toLowerCase())).size === items.length, {
      error: 'Each line item can appear only once per delivery.',
    }),
  receivedAt: z.iso
    .datetime({ offset: true, error: 'receivedAt must be an ISO 8601 date-time, e.g. 2026-12-03T09:30:00Z.' })
    .optional(),
  comment: optionalText('Comment', 1000),
  /** Optional client-generated key (8-100 chars). Re-sending the same key for a requisition is rejected. */
  idempotencyKey: z
    .string({ error: 'idempotencyKey must be text.' })
    .trim()
    .min(8, 'idempotencyKey must be at least 8 characters.')
    .max(100, 'idempotencyKey must be 100 characters or fewer.')
    .optional(),
});

export type OrderRequisitionInput = z.infer<typeof orderRequisitionSchema>;
export type ReceiveRequisitionInput = z.infer<typeof receiveRequisitionSchema>;
