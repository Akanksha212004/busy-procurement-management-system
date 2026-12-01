import { z } from 'zod';

export const receivingLineEntrySchema = z.object({
  lineItemId: z.string().min(1),
  sku: z.string().min(1),
  receiveNowQty: z
    .number({ message: 'Enter a valid quantity.' })
    .int('Quantity must be a whole number.')
    .min(0, 'Quantity cannot be negative.'),
  condition: z.enum(['GOOD', 'DAMAGED']),
  damageNotes: z.string().trim().max(300).optional(),
});

export const receivingFormSchema = z.object({
  notes: z.string().trim().max(1000).optional(),
  entries: z.array(receivingLineEntrySchema),
});

export type ReceivingFormValues = z.infer<typeof receivingFormSchema>;
