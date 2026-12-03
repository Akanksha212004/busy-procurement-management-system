import { z } from 'zod';

const decimalQuantity = z
  .number({ error: 'Enter a quantity greater than zero.' })
  .gt(0, 'Quantity must be greater than zero.')
  .lt(1_000_000_000, 'Quantity is too large.');

const decimalPrice = z
  .number({ error: 'Enter a unit price.' })
  .gte(0, 'Unit price cannot be negative.')
  .lt(1_000_000_000_000, 'Unit price is too large.');

export const requisitionLineItemSchema = z.object({
  serverId: z.string().optional(),
  itemName: z
    .string()
    .trim()
    .min(1, 'Item name is required.')
    .max(255, 'Item name must be 255 characters or fewer.'),
  description: z
    .string()
    .trim()
    .max(255, 'Item notes must be 255 characters or fewer.'),
  quantity: decimalQuantity,
  unit: z
    .string()
    .trim()
    .min(1, 'Unit is required.')
    .max(20, 'Unit must be 20 characters or fewer.'),
  unitPrice: decimalPrice,
});

export const requisitionFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Title must be at least 3 characters.')
    .max(150, 'Title must be 150 characters or fewer.'),
  description: z
    .string()
    .trim()
    .max(2000, 'Description must be 2,000 characters or fewer.'),
  vendorName: z
    .string()
    .trim()
    .max(150, 'Vendor name must be 150 characters or fewer.'),
  department: z
    .string()
    .trim()
    .max(100, 'Department must be 100 characters or fewer.'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  neededBy: z
    .string()
    .refine((value) => value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value), {
      message: 'Use a valid date.',
    }),
  lineItems: z.array(requisitionLineItemSchema).max(100, 'A request can have at most 100 items.'),
});

export type RequisitionFormValues = z.infer<typeof requisitionFormSchema>;

export const approvalDecisionReasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Enter at least 3 characters.')
    .max(1000, 'Keep this to 1,000 characters or fewer.'),
});

export type ApprovalDecisionReasonValues = z.infer<typeof approvalDecisionReasonSchema>;

export const optionalCommentSchema = z.object({
  comment: z.string().trim().max(1000, 'Keep this to 1,000 characters or fewer.'),
});

export type OptionalCommentValues = z.infer<typeof optionalCommentSchema>;
