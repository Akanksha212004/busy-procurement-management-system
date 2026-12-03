import { prisma } from '../../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './db';
import { createAssigned, createSubmitted, idOf, singleLine } from './approval';
import { createApprovedReq, createOrderedReq, receive } from './receiving';
import { signIn, type Client } from './requisition';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD, `days` from today (UTC). Negative = past. */
export function dayOffset(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

export interface World {
  rita: Client; // requester
  sam: Client; // requester
  alan: Client; // approver (limit 25000.50)
  bea: Client; // approver (limit 100000)
  ids: { rita: string; sam: string; alan: string; bea: string };
}

/** Two requesters and two approvers, all signed in through the real login endpoint. */
export async function buildWorld(): Promise<World> {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeRequester('sam@example.com');
  await makeApprover('alan@example.com', '25000.50');
  await makeApprover('bea@example.com', '100000.00');
  return {
    rita: await signIn('rita@example.com', REQUESTER_PASSWORD),
    sam: await signIn('sam@example.com', REQUESTER_PASSWORD),
    alan: await signIn('alan@example.com', APPROVER_PASSWORD),
    bea: await signIn('bea@example.com', APPROVER_PASSWORD),
    ids: {
      rita: await idOf('rita@example.com'),
      sam: await idOf('sam@example.com'),
      alan: await idOf('alan@example.com'),
      bea: await idOf('bea@example.com'),
    },
  };
}

/** Moves an ORDERED requisition's expected delivery date (the order endpoint refuses past dates). */
export function setExpectedDelivery(id: string, date: string | null) {
  return prisma.requisition.update({ where: { id }, data: { expectedDeliveryDate: date ? new Date(`${date}T00:00:00.000Z`) : null } });
}

/** An ORDERED requisition with a single line (quantity `qty`, price `price`), via the real endpoints. */
export async function orderedSingleLine(
  requester: Client,
  approver: Client,
  approverEmail: string,
  opts: { qty?: number | string; price?: string; title?: string; vendorName?: string; department?: string; priority?: string; expected?: string | null } = {},
): Promise<string> {
  const id = await createOrderedReq(requester, approver, approverEmail, {
    title: opts.title ?? 'Single line order',
    ...(opts.vendorName !== undefined ? { vendorName: opts.vendorName } : {}),
    ...(opts.department !== undefined ? { department: opts.department } : {}),
    ...(opts.priority !== undefined ? { priority: opts.priority } : {}),
    lineItems: [{ itemName: 'Widget', quantity: opts.qty ?? 10, unit: 'box', unitPrice: opts.price ?? '10.00' }],
  });
  if (opts.expected !== undefined) await setExpectedDelivery(id, opts.expected);
  return id;
}

export async function firstLineId(client: Client, id: string): Promise<string> {
  const res = await client.get(`/api/requisitions/${id}`);
  return res.body.data.lineItems[0].id as string;
}

export async function receiveQty(client: Client, id: string, lineItemId: string, quantity: number | string) {
  const res = await receive(client, id, [{ lineItemId, quantity }]);
  if (res.status !== 201) throw new Error(`receive failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res;
}

export { createApprovedReq, createAssigned, createOrderedReq, createSubmitted, singleLine };
