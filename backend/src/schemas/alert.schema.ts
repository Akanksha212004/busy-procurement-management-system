import { z } from 'zod';

const optionalComment = (max: number) =>
  z
    .string({ error: 'Comment must be text.' })
    .trim()
    .max(max, `Comment must be ${max} characters or fewer.`)
    .nullish()
    .transform((value) => (value ? value : null));

export const listOverdueAlertsQuerySchema = z.object({
  /** active (default): needs attention; dismissed: acknowledged by an approver; all: both. */
  status: z.enum(['active', 'dismissed', 'all'], { error: 'status must be active, dismissed or all.' }).optional().default('active'),
  page: z.coerce.number({ error: 'page must be a number.' }).int().min(1).max(100_000).optional().default(1),
  pageSize: z.coerce.number({ error: 'pageSize must be a number.' }).int().min(1).max(100).optional().default(20),
});

/** Dismiss an alert. The dismisser and the time are server-owned (strict: sending them is a 400). */
export const dismissOverdueAlertSchema = z.strictObject({
  comment: optionalComment(500),
});

/** Calendar date YYYY-MM-DD (real calendar dates only). */
const dateField = (label: string) => z.iso.date({ error: `${label} must be a date in YYYY-MM-DD format.` });

/**
 * Change the delivery dates of an ORDERED requisition. `null` clears a date. At least one date must be sent.
 * Who may change which date is decided by the service (neededBy: the requester who owns it;
 * expectedDeliveryDate: the approver who placed the order).
 */
export const changeDeliveryDatesSchema = z
  .strictObject({
    neededBy: dateField('Needed-by date').nullable().optional(),
    expectedDeliveryDate: dateField('Expected delivery date').nullable().optional(),
    comment: optionalComment(1000),
  })
  .refine((body) => body.neededBy !== undefined || body.expectedDeliveryDate !== undefined, {
    error: 'Send neededBy and/or expectedDeliveryDate.',
    path: ['neededBy'],
  });

export type ListOverdueAlertsQuery = z.infer<typeof listOverdueAlertsQuerySchema>;
export type DismissOverdueAlertInput = z.infer<typeof dismissOverdueAlertSchema>;
export type ChangeDeliveryDatesInput = z.infer<typeof changeDeliveryDatesSchema>;
