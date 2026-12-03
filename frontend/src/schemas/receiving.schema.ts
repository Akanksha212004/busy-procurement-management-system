import { z } from 'zod';

const positiveDecimalText = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,3})?$/, 'Use a number with up to 3 decimal places.')
  .refine((value) => !/^0+(\.0+)?$/.test(value), 'Quantity must be greater than zero.');

export const receiveFormSchema = z.object({
  comment: z.string().trim().max(1000, 'Keep this to 1,000 characters or fewer.'),
  items: z.array(
    z.object({
      lineItemId: z.string().min(1),
      itemName: z.string(),
      outstanding: z.number(),
      quantity: z.string().trim(),
      comment: z.string().trim().max(500, 'Keep this to 500 characters or fewer.'),
    })
  ),
});

export type ReceiveFormValues = z.infer<typeof receiveFormSchema>;

export function parseReceiveQuantities(values: ReceiveFormValues): {
  items: { lineItemId: string; quantity: string; comment?: string }[];
  error?: string;
} {
  const items: { lineItemId: string; quantity: string; comment?: string }[] = [];
  for (const line of values.items) {
    if (!line.quantity.trim()) continue;
    const parsed = positiveDecimalText.safeParse(line.quantity);
    if (!parsed.success) {
      return { items: [], error: `${line.itemName}: ${parsed.error.issues[0]?.message ?? 'Invalid quantity.'}` };
    }
    const outstanding = line.outstanding;
    if (Number(parsed.data) > outstanding + 1e-9) {
      return {
        items: [],
        error: `${line.itemName}: you can record at most ${outstanding} still outstanding.`,
      };
    }
    items.push({
      lineItemId: line.lineItemId,
      quantity: parsed.data,
      ...(line.comment.trim() ? { comment: line.comment.trim() } : {}),
    });
  }
  if (items.length === 0) {
    return { items: [], error: 'Enter a quantity for at least one item.' };
  }
  return { items };
}

export const orderFormSchema = z.object({
  purchaseOrderNumber: z.string().trim().max(100, 'Purchase order number must be 100 characters or fewer.'),
  expectedDeliveryDate: z.string(),
  notes: z.string().trim().max(1000, 'Notes must be 1,000 characters or fewer.'),
});

export type OrderFormValues = z.infer<typeof orderFormSchema>;

export const deliveryDateSchema = z.object({
  neededBy: z.string(),
  expectedDeliveryDate: z.string(),
  comment: z.string().trim().max(1000),
});

export type DeliveryDateFormValues = z.infer<typeof deliveryDateSchema>;
