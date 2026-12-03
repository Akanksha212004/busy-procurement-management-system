import { createAssigned } from './approval';
import type { Client } from './requisition';

export interface Line {
  id: string;
  lineNumber: number;
  itemName: string;
  quantity: number;
  receivedQuantity: number;
  outstandingQuantity: number;
}

/** Submitted, assigned to `approverEmail` and APPROVED through the real endpoints. */
export async function createApprovedReq(requester: Client, approver: Client, approverEmail: string, overrides: Record<string, unknown> = {}) {
  const req = await createAssigned(requester, approverEmail, overrides);
  const res = await approver.post(`/api/requisitions/${req.id}/approve`).send({});
  if (res.status !== 200) throw new Error(`approve failed: ${res.status} ${JSON.stringify(res.body)}`);
  return req.id;
}

export function orderIt(approver: Client, id: string, body: Record<string, unknown> = {}) {
  return approver.post(`/api/requisitions/${id}/order`).send(body);
}

/** APPROVED -> ORDERED through the real endpoints. Returns the id. */
export async function createOrderedReq(requester: Client, approver: Client, approverEmail: string, overrides: Record<string, unknown> = {}) {
  const id = await createApprovedReq(requester, approver, approverEmail, overrides);
  const res = await orderIt(approver, id, { purchaseOrderNumber: 'PO-1001' });
  if (res.status !== 200) throw new Error(`order failed: ${res.status} ${JSON.stringify(res.body)}`);
  return id;
}

export async function linesOf(client: Client, id: string): Promise<Line[]> {
  const res = await client.get(`/api/requisitions/${id}`);
  if (res.status !== 200) throw new Error(`get failed: ${res.status}`);
  return res.body.data.lineItems as Line[];
}

export function receive(client: Client, id: string, items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) {
  return client.post(`/api/requisitions/${id}/receive`).send({ items, ...extra });
}

export function receivingHistory(client: Client, id: string) {
  return client.get(`/api/requisitions/${id}/receiving-history`);
}
