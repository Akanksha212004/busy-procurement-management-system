import { prisma } from '../../src/lib/prisma';
import { createApprovedReq, orderIt } from './receiving';
import { dayOffset, type World } from './module5';

export { dayOffset };

export interface OrderedOptions {
  /** Needed-by date given at creation (null = none). Default: none, so only the expected date drives the alert. */
  neededBy?: string | null;
  /** Expected delivery date given when ordering (must not be in the past: the real clock applies). */
  expected?: string | null;
  lines?: Array<{ itemName: string; quantity: number | string; unitPrice: string; unit?: string }>;
  title?: string;
  /** Which approver orders (default alan). */
  orderer?: 'alan' | 'bea';
}

/**
 * An ORDERED requisition raised by Rita, approved by Alan (assigned to him) and ordered, entirely through the
 * real endpoints. Dates are the only thing controlled by the caller.
 */
export async function orderedWithDates(w: World, opts: OrderedOptions = {}): Promise<string> {
  const id = await createApprovedReq(w.rita, w.alan, 'alan@example.com', {
    title: opts.title ?? 'Alert test order',
    neededBy: opts.neededBy ?? null,
    lineItems: opts.lines ?? [{ itemName: 'Widget', quantity: 10, unit: 'box', unitPrice: '10.00' }],
  });
  const orderer = opts.orderer === 'bea' ? w.bea : w.alan;
  const res = await orderIt(orderer, id, {
    purchaseOrderNumber: 'PO-6000',
    ...(opts.expected ? { expectedDeliveryDate: opts.expected } : {}),
  });
  if (res.status !== 200) throw new Error(`order failed: ${res.status} ${JSON.stringify(res.body)}`);
  return id;
}

export async function dueDateRevisionOf(id: string): Promise<number> {
  return (await prisma.requisition.findUniqueOrThrow({ where: { id } })).dueDateRevision;
}

/** Noon UTC on a YYYY-MM-DD date: a fixed "now" for the mocked clock. */
export const noonUtc = (date: string): Date => new Date(`${date}T12:00:00.000Z`);
