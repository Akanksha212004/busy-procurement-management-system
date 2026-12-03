import { z } from 'zod';

const optionalComment = z
  .string({ error: 'Comment must be text.' })
  .trim()
  .max(1000, 'Comment must be 1000 characters or fewer.')
  .optional()
  .transform((value) => (value ? value : null));

export const assignApproverSchema = z.object({
  approverId: z.uuid({ error: 'approverId must be a valid UUID.' }),
  comment: optionalComment,
});

export const approveRequisitionSchema = z.object({
  comment: optionalComment,
});

export const rejectRequisitionSchema = z.object({
  /** Mandatory: a blank / whitespace-only reason is rejected. */
  reason: z
    .string({ error: 'A rejection reason is required.' })
    .trim()
    .min(3, 'A rejection reason of at least 3 characters is required.')
    .max(1000, 'Rejection reason must be 1000 characters or fewer.'),
});

export const MAX_BULK_APPROVAL = 50;

export const bulkApproveSchema = z.object({
  ids: z
    .array(z.uuid({ error: 'Each id must be a valid UUID.' }), { error: 'ids must be an array of requisition ids.' })
    .min(1, 'Select at least one requisition.')
    .max(MAX_BULK_APPROVAL, `You can approve at most ${MAX_BULK_APPROVAL} requisitions at once.`)
    // Duplicates are rejected (not silently collapsed) so the number of results always equals
    // the number of ids the client sent.
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
      error: 'ids must not contain duplicates.',
    }),
  comment: optionalComment,
});

export type AssignApproverInput = z.infer<typeof assignApproverSchema>;
export type ApproveRequisitionInput = z.infer<typeof approveRequisitionSchema>;
export type RejectRequisitionInput = z.infer<typeof rejectRequisitionSchema>;
export type BulkApproveInput = z.infer<typeof bulkApproveSchema>;
