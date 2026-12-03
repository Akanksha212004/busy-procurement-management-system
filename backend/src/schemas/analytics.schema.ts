import { z } from 'zod';
import { booleanQuery } from './requisition.schema';

/** Number of calendar weeks (Monday-start, UTC) ending with the current week. */
const weeksField = z.coerce
  .number({ error: 'weeks must be a number.' })
  .int('weeks must be a whole number.')
  .min(1, 'weeks must be at least 1.')
  .max(52, 'weeks must be at most 52.')
  .optional()
  .default(12);

export const trendsQuerySchema = z.object({ weeks: weeksField });

export const statusDistributionQuerySchema = z.object({
  /** active (default) hides archived; archived shows only archived; all shows both. */
  archived: z.enum(['active', 'archived', 'all'], { error: 'archived must be active, archived or all.' }).optional().default('active'),
});

export const spendQuerySchema = z.object({
  weeks: weeksField,
  /** How many departments / vendors to list (the rest are folded into no row; totals still cover everything). */
  top: z.coerce.number({ error: 'top must be a number.' }).int().min(1).max(25).optional().default(5),
});

export const overdueQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export const exportOpenCommitmentsQuerySchema = z.object({
  /** true: only commitments whose expected delivery date has passed. */
  overdue: booleanQuery.optional(),
  /** Case-insensitive "contains" on the vendor name. */
  vendor: z.string().trim().min(1).max(150).optional(),
  /** Case-insensitive exact department match. */
  department: z.string().trim().min(1).max(100).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'], { error: 'Priority must be LOW, MEDIUM, HIGH or URGENT.' }).optional(),
});

export type TrendsQuery = z.infer<typeof trendsQuerySchema>;
export type StatusDistributionQuery = z.infer<typeof statusDistributionQuerySchema>;
export type SpendQuery = z.infer<typeof spendQuerySchema>;
export type OverdueQuery = z.infer<typeof overdueQuerySchema>;
export type ExportOpenCommitmentsQuery = z.infer<typeof exportOpenCommitmentsQuerySchema>;
