import { prisma } from '../../src/lib/prisma';
import type { Client } from './requisition';
import { createDraft } from './requisition';

export async function idOf(email: string): Promise<string> {
  return (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
}

/** Creates a draft with the standard payload (total 4348.47) and submits it. */
export async function createSubmitted(requester: Client, overrides: Record<string, unknown> = {}) {
  const draft = await createDraft(requester, overrides);
  const res = await requester.post(`/api/requisitions/${draft.id}/submit`).send();
  if (res.status !== 200) throw new Error(`submit failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; status: string; totalAmount: number };
}

export function assignTo(client: Client, requisitionId: string, approverId: string, comment?: string) {
  return client.post(`/api/requisitions/${requisitionId}/assign-approver`).send({ approverId, ...(comment ? { comment } : {}) });
}

/** Submitted AND assigned to the given approver (assigned by the owner, through the real endpoint). */
export async function createAssigned(requester: Client, approverEmail: string, overrides: Record<string, unknown> = {}) {
  const submitted = await createSubmitted(requester, overrides);
  const res = await assignTo(requester, submitted.id, await idOf(approverEmail));
  if (res.status !== 200) throw new Error(`assign failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; status: string; totalAmount: number };
}

/**
 * Event types introduced by Module 6 (the complete timeline). `auditEvents` hides them so the Module 3 / 4
 * tests keep asserting exactly what they always asserted (assignment, decision, order, final receipt);
 * `fullAuditEvents` returns everything, and the Module 6 tests use it.
 */
export const MODULE6_EVENT_TYPES = ['CREATED', 'EDITED', 'SUBMITTED', 'PARTIALLY_RECEIVED', 'DELIVERY_DATE_CHANGED', 'ALERT_DISMISSED'] as const;

export function auditEvents(requisitionId: string) {
  return prisma.requisitionAuditEvent.findMany({
    where: { requisitionId, eventType: { notIn: [...MODULE6_EVENT_TYPES] } },
    orderBy: [{ createdAt: 'asc' }, { seq: 'asc' }],
  });
}

/** The complete permanent timeline of a requisition, oldest first. */
export function fullAuditEvents(requisitionId: string) {
  return prisma.requisitionAuditEvent.findMany({ where: { requisitionId }, orderBy: [{ createdAt: 'asc' }, { seq: 'asc' }] });
}

/** A one-line payload whose single line costs `amount` (quantity 1). */
export const singleLine = (amount: string, title = 'Single line') => ({
  title,
  lineItems: [{ itemName: 'Item', quantity: 1, unitPrice: amount }],
});
