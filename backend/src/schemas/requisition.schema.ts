import { z } from 'zod';

export const REQUISITION_MAX_LINE_ITEMS = 100;

/**
 * Money / quantity input. Accepts a JSON number or a decimal string (the frontend form may send
 * either), validates it as an exact decimal and returns a normalised STRING so no float ever
 * reaches the arithmetic. Numbers that stringify with an exponent (1e-7) or too many digits
 * (0.30000000000000004) are rejected.
 */
function decimalField(label: string, opts: { intDigits: number; fracDigits: number; positive: boolean }) {
  const pattern = new RegExp(`^\\d{1,${opts.intDigits}}(\\.\\d{1,${opts.fracDigits}})?$`);
  const shape = `at most ${opts.intDigits} whole digits and ${opts.fracDigits} decimals`;
  return z
    .union([z.number({ error: `${label} is required.` }), z.string({ error: `${label} is required.` })], {
      error: `${label} must be a number.`,
    })
    .transform((raw, ctx) => {
      if (typeof raw === 'number' && !Number.isFinite(raw)) {
        ctx.addIssue({ code: 'custom', message: `${label} must be a number.` });
        return z.NEVER;
      }
      const text = (typeof raw === 'number' ? String(raw) : raw.trim()).replace(/^\+/, '');
      if (text.startsWith('-')) {
        ctx.addIssue({ code: 'custom', message: `${label} cannot be negative.` });
        return z.NEVER;
      }
      if (!pattern.test(text)) {
        ctx.addIssue({ code: 'custom', message: `${label} must be a plain number with ${shape}.` });
        return z.NEVER;
      }
      const isZero = /^0+(\.0+)?$/.test(text);
      if (opts.positive && isZero) {
        ctx.addIssue({ code: 'custom', message: `${label} must be greater than zero.` });
        return z.NEVER;
      }
      return text;
    });
}

/** Exported so receiving (Module 4) validates quantities exactly like line items do. */
export const quantityField = decimalField('Quantity', { intDigits: 9, fracDigits: 3, positive: true });
const unitPriceField = decimalField('Unit price', { intDigits: 12, fracDigits: 2, positive: false });

const lineItemSchema = z.strictObject({
  /** Optional: send the id of an existing line to keep its identity when editing a draft. */
  id: z.uuid({ error: 'Line item id must be a valid UUID.' }).optional(),
  /** Product / item name (required). */
  itemName: z
    .string({ error: 'Item name is required.' })
    .trim()
    .min(1, 'Item name is required.')
    .max(255, 'Item name must be 255 characters or fewer.'),
  /** Optional extra detail (model, specification, notes). */
  description: z
    .string({ error: 'Line item description must be text.' })
    .trim()
    .max(255, 'Line item description must be 255 characters or fewer.')
    .optional()
    .default(''),
  quantity: quantityField,
  unit: z
    .string({ error: 'Unit must be text.' })
    .trim()
    .min(1, 'Unit cannot be empty.')
    .max(20, 'Unit must be 20 characters or fewer.')
    .optional()
    .default('each'),
  unitPrice: unitPriceField,
});

const lineItemsSchema = z
  .array(lineItemSchema, { error: 'Line items must be a list.' })
  .max(REQUISITION_MAX_LINE_ITEMS, `A requisition can have at most ${REQUISITION_MAX_LINE_ITEMS} line items.`)
  .refine(
    (items) => {
      const ids = items.map((i) => i.id).filter((id): id is string => id !== undefined);
      return new Set(ids).size === ids.length;
    },
    'Line item ids must be unique.',
  );

const titleField = z
  .string({ error: 'Title is required.' })
  .trim()
  .min(3, 'Title must be at least 3 characters.')
  .max(150, 'Title must be 150 characters or fewer.');

const descriptionField = z
  .string({ error: 'Description must be text.' })
  .trim()
  .max(2000, 'Description must be 2000 characters or fewer.');

const departmentField = z
  .string({ error: 'Department must be text.' })
  .trim()
  .max(100, 'Department must be 100 characters or fewer.');

const vendorNameField = z
  .string({ error: 'Vendor name must be text.' })
  .trim()
  .max(150, 'Vendor name must be 150 characters or fewer.');

const priorityField = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'], {
  error: 'Priority must be LOW, MEDIUM, HIGH or URGENT.',
});

/** Calendar date YYYY-MM-DD (real calendar dates only). */
const neededByField = z.iso.date({ error: 'Needed-by must be a date in YYYY-MM-DD format.' });

/**
 * Create. `strictObject`: totals, status, requester and archive state are server-owned, so a
 * client that sends `totalAmount`, `lineTotal`, `status`, `requesterId` ... gets a 400 instead
 * of the value being silently ignored.
 */
export const createRequisitionSchema = z.strictObject({
  title: titleField,
  description: descriptionField.optional().default(''),
  /** Defaults to the requester's own department. */
  department: departmentField.optional(),
  vendorName: vendorNameField.optional().default(''),
  priority: priorityField.optional().default('MEDIUM'),
  neededBy: neededByField.nullable().optional(),
  lineItems: lineItemsSchema.optional().default([]),
});

/**
 * Edit a draft (PUT and PATCH share this). Only the fields that are present change.
 * When `lineItems` is present it REPLACES the whole set of lines.
 */
export const updateRequisitionSchema = z
  .strictObject({
    title: titleField.optional(),
    description: descriptionField.optional(),
    department: departmentField.optional(),
    vendorName: vendorNameField.optional(),
    priority: priorityField.optional(),
    neededBy: neededByField.nullable().optional(),
    lineItems: lineItemsSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update.' });

export const requisitionIdParamsSchema = z.object({
  id: z.uuid({ error: 'Requisition id must be a valid UUID.' }),
});

export const booleanQuery = z
  .enum(['true', 'false'], { error: 'must be "true" or "false"' })
  .transform((value) => value === 'true');

/** Exact non-negative money filter (string in, string out, so no float ever reaches a query). */
const amountFilter = (label: string) =>
  z
    .string({ error: `${label} must be a number.` })
    .trim()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, `${label} must be a plain non-negative number with at most 2 decimals.`);

const dateFilter = (label: string) => z.iso.date({ error: `${label} must be a date in YYYY-MM-DD format.` });

export const REQUISITION_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'totalAmount',
  'neededBy',
  'requisitionNumber',
  // Added in Module 5:
  'title',
  'status',
  'priority',
  'submittedAt',
  'expectedDeliveryDate',
] as const;

/**
 * List / search. Every parameter is optional and validated; filtering, sorting and pagination all run in
 * PostgreSQL (see listRequisitions). Parameters added in Module 5 are marked below; the original ones
 * keep their meaning and defaults.
 */
export const listRequisitionsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
    status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED']).optional(),
    /** active (default) hides archived; archived shows only archived; all shows both. */
    archived: z.enum(['active', 'archived', 'all']).optional().default('active'),
    /** Only my own requisitions (approvers otherwise also see everyone's submitted ones). */
    mine: booleanQuery.optional(),
    /** Only requisitions currently assigned to me for a decision (approver inbox). */
    assignedToMe: booleanQuery.optional(),
    /** Free text: title, vendor, description, PO number, line item names, or a number like "42" / "REQ-000042". */
    q: z.string().trim().max(100).optional(),
    sortBy: z.enum(REQUISITION_SORT_FIELDS).optional().default('updatedAt'),
    sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),

    // ---- Module 5 filters (all optional, all AND-ed together) ----
    priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'], { error: 'Priority must be LOW, MEDIUM, HIGH or URGENT.' }).optional(),
    /** Case-insensitive exact department match. */
    department: z.string().trim().min(1).max(100).optional(),
    /** Case-insensitive "contains" match on the vendor name. */
    vendor: z.string().trim().min(1).max(150).optional(),
    requesterId: z.uuid({ error: 'requesterId must be a valid UUID.' }).optional(),
    /** Inclusive calendar-date ranges (UTC). */
    createdFrom: dateFilter('createdFrom').optional(),
    createdTo: dateFilter('createdTo').optional(),
    neededFrom: dateFilter('neededFrom').optional(),
    neededTo: dateFilter('neededTo').optional(),
    minAmount: amountFilter('minAmount').optional(),
    maxAmount: amountFilter('maxAmount').optional(),
    /** true: only ORDERED requisitions whose expected delivery date has passed (see GET /api/commitments/open/export). */
    overdue: booleanQuery.optional(),
  })
  .superRefine((value, ctx) => {
    const reversed = (from: string | undefined, to: string | undefined) => from !== undefined && to !== undefined && from > to;
    if (reversed(value.createdFrom, value.createdTo)) {
      ctx.addIssue({ code: 'custom', path: ['createdFrom'], message: 'createdFrom must not be after createdTo.' });
    }
    if (reversed(value.neededFrom, value.neededTo)) {
      ctx.addIssue({ code: 'custom', path: ['neededFrom'], message: 'neededFrom must not be after neededTo.' });
    }
    if (value.minAmount !== undefined && value.maxAmount !== undefined && Number(value.minAmount) > Number(value.maxAmount)) {
      ctx.addIssue({ code: 'custom', path: ['minAmount'], message: 'minAmount must not be greater than maxAmount.' });
    }
  });

export type CreateRequisitionInput = z.infer<typeof createRequisitionSchema>;
export type UpdateRequisitionInput = z.infer<typeof updateRequisitionSchema>;
export type ListRequisitionsQuery = z.infer<typeof listRequisitionsQuerySchema>;
export type LineItemInput = z.infer<typeof lineItemSchema>;
