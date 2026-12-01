import { z } from 'zod';

export const LINE_ITEM_CATEGORIES = [
  'IT Hardware',
  'Peripherals',
  'Office Furniture',
  'Software',
  'Cloud & SaaS',
  'Facilities',
  'Office Supplies',
  'Professional Services',
] as const;

export const requisitionLineItemSchema = z.object({
  sku: z
    .string()
    .trim()
    .min(1, 'SKU is required.')
    .max(40, 'SKU must be 40 characters or fewer.'),
  name: z
    .string()
    .trim()
    .min(2, 'Item name is required.')
    .max(160, 'Item name must be 160 characters or fewer.'),
  description: z.string().trim().max(300).optional(),
  category: z.enum(LINE_ITEM_CATEGORIES),
  quantity: z
    .number({ message: 'Enter a valid quantity.' })
    .int('Quantity must be a whole number.')
    .min(1, 'Quantity must be at least 1.')
    .max(100000, 'Quantity exceeds maximum limit.'),
  unitPrice: z
    .number({ message: 'Enter a valid unit price.' })
    .min(0.01, 'Unit price must be greater than $0.00.')
    .max(10000000, 'Unit price exceeds maximum limit.'),
});

export const requisitionFormSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Requisition title must be at least 3 characters.')
    .max(150, 'Title must be 150 characters or fewer.'),
  vendorId: z.string().trim().min(1, 'Select or enter a preferred vendor.'),
  neededByDate: z.string().min(1, 'Needed-by date is required.'),
  departmentId: z.string().trim().min(1, 'Department / cost center is required.'),
  justification: z
    .string()
    .trim()
    .min(10, 'Provide a business justification of at least 10 characters.')
    .max(2000, 'Justification must be 2,000 characters or fewer.'),
  lineItems: z
    .array(requisitionLineItemSchema)
    .min(1, 'At least one line item is required.'),
});

export type RequisitionFormValues = z.infer<typeof requisitionFormSchema>;

export const approvalDecisionReasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'Please provide a clear reason (at least 5 characters).')
    .max(1000, 'Reason must be 1,000 characters or fewer.'),
});

export type ApprovalDecisionReasonValues = z.infer<
  typeof approvalDecisionReasonSchema
>;

export const commentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Comment cannot be empty.')
    .max(1500, 'Comment must be 1,500 characters or fewer.'),
});

export type CommentFormValues = z.infer<typeof commentSchema>;

export const approvalPolicySchema = z.object({
  tierName: z.string().trim().min(2, 'Tier name is required.'),
  autoApproveThreshold: z
    .number({ message: 'Enter a valid amount.' })
    .min(0, 'Must be 0 or greater.'),
  standardApproverLimit: z
    .number({ message: 'Enter a valid amount.' })
    .min(1, 'Approver limit must be greater than 0.'),
  executiveEscalationThreshold: z
    .number({ message: 'Enter a valid amount.' })
    .min(1, 'Escalation threshold must be greater than 0.'),
  slaTargetHours: z
    .number({ message: 'Enter a valid number of hours.' })
    .min(1, 'SLA target must be at least 1 hour.')
    .max(720, 'SLA target cannot exceed 720 hours.'),
});

export type ApprovalPolicyFormValues = z.infer<typeof approvalPolicySchema>;
