import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { buildWorld, type World } from './helpers/module5';
import { fullAuditEvents, idOf } from './helpers/approval';
import { createDraft, validPayload } from './helpers/requisition';
import { createApprovedReq, linesOf, orderIt, receive } from './helpers/receiving';
import { dayOffset } from './helpers/module6';

let w: World;
const HIST = (id: string) => `/api/requisitions/${id}/history`;
const types = (events: Array<{ eventType: string }>): string[] => events.map((e) => e.eventType);
type Ev = { eventType: string; actor: { id: string; name: string; role: string }; comment: string | null; createdAt: string; previousStatus: string; newStatus: string; assignedApprover: { id: string } | null; details: any };
const history = async (c: World['rita'], id: string) => (await c.get(HIST(id))).body.data.items as Ev[];

beforeEach(async () => {
  w = await buildWorld();
});

describe('the complete requisition timeline, in order', () => {
  it('records creation, edits, submission, assignment, rejection (with reason) — for a rejected requisition', async () => {
    const draft = await createDraft(w.rita);
    await w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Laptops, revised', priority: 'URGENT' });
    await w.rita.patch(`/api/requisitions/${draft.id}`).send({ neededBy: dayOffset(40) });
    expect((await w.rita.post(`/api/requisitions/${draft.id}/submit`).send()).status).toBe(200);
    expect((await w.rita.post(`/api/requisitions/${draft.id}/assign-approver`).send({ approverId: w.ids.alan, comment: 'Please look' })).status).toBe(200);
    expect((await w.alan.post(`/api/requisitions/${draft.id}/reject`).send({ reason: 'Over budget this quarter' })).status).toBe(200);

    const items = await history(w.rita, draft.id);
    expect(types(items)).toEqual(['CREATED', 'EDITED', 'EDITED', 'SUBMITTED', 'APPROVER_ASSIGNED', 'REJECTED']);
    expect(items.map((e) => [e.previousStatus, e.newStatus])).toEqual([
      ['DRAFT', 'DRAFT'], ['DRAFT', 'DRAFT'], ['DRAFT', 'DRAFT'], ['DRAFT', 'SUBMITTED'], ['SUBMITTED', 'SUBMITTED'], ['SUBMITTED', 'REJECTED'],
    ]);
    expect(items[0]).toMatchObject({ actor: { id: w.ids.rita, name: 'Rita Requester', role: 'REQUESTER' }, details: { title: 'Laptops for the design team', totalAmount: 4348.47, lineItemCount: 2 } });
    expect(items[1]!.details).toEqual({ changedFields: ['title', 'priority'], changes: { title: { from: 'Laptops for the design team', to: 'Laptops, revised' }, priority: { from: 'HIGH', to: 'URGENT' } } });
    expect(items[2]!.details.changes.neededBy.to).toBe(dayOffset(40));
    expect(items[3]).toMatchObject({ actor: { id: w.ids.rita }, details: { totalAmount: 4348.47, lineItemCount: 2 } });
    expect(items[4]).toMatchObject({ comment: 'Please look', assignedApprover: { id: w.ids.alan } });
    expect(items[5]).toMatchObject({ actor: { id: w.ids.alan, role: 'APPROVER' }, comment: 'Over budget this quarter' });

    const stamps = items.map((e) => Date.parse(e.createdAt));
    expect(stamps).toEqual([...stamps].sort((a, b) => a - b));
  });

  it('records approval, ordering, a PARTIAL receipt and the FINAL receipt — for a received requisition', async () => {
    const id = await createApprovedReq(w.rita, w.alan, 'alan@example.com', { lineItems: [{ itemName: 'Cable', quantity: 10, unitPrice: '2.00' }, { itemName: 'Plug', quantity: 4, unitPrice: '1.00' }] });
    expect((await orderIt(w.alan, id, { purchaseOrderNumber: 'PO-77', notes: 'Ship in two parts' })).status).toBe(200);
    const [cable, plug] = await linesOf(w.rita, id);
    expect((await receive(w.rita, id, [{ lineItemId: cable!.id, quantity: 6 }], { comment: 'First pallet' })).status).toBe(201);
    expect((await receive(w.rita, id, [{ lineItemId: cable!.id, quantity: 4 }, { lineItemId: plug!.id, quantity: 4 }], { comment: 'Rest arrived' })).status).toBe(201);

    const items = await history(w.alan, id);
    expect(types(items)).toEqual(['CREATED', 'SUBMITTED', 'APPROVER_ASSIGNED', 'APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED']);

    const partial = items[5]!;
    expect(partial).toMatchObject({ actor: { id: w.ids.rita, role: 'REQUESTER' }, previousStatus: 'ORDERED', newStatus: 'ORDERED', comment: 'First pallet' });
    expect(partial.details.lines).toEqual([{ lineItemId: cable!.id, lineNumber: 1, itemName: 'Cable', quantity: 6, outstandingAfter: 4 }]);
    const receipts = await prisma.requisitionReceipt.findMany({ where: { requisitionId: id }, orderBy: { createdAt: 'asc' } });
    expect(partial.details.receiptId).toBe(receipts[0]!.id);

    const final = items[6]!;
    expect(final).toMatchObject({ previousStatus: 'ORDERED', newStatus: 'RECEIVED', comment: 'Rest arrived' });
    expect(final.details.lines.map((l: { itemName: string; quantity: number; outstandingAfter: number }) => [l.itemName, l.quantity, l.outstandingAfter])).toEqual([['Cable', 4, 0], ['Plug', 4, 0]]);
    expect(final.details.receiptId).toBe(receipts[1]!.id);
  });

  it('one event per delivery: three partial deliveries make three PARTIALLY_RECEIVED events before the RECEIVED one', async () => {
    const id = await createApprovedReq(w.rita, w.alan, 'alan@example.com', { lineItems: [{ itemName: 'Box', quantity: 9, unitPrice: '1.00' }] });
    await orderIt(w.alan, id);
    const [line] = await linesOf(w.rita, id);
    for (const q of [3, 3, 2]) expect((await receive(w.rita, id, [{ lineItemId: line!.id, quantity: q }])).status).toBe(201);
    expect(types(await history(w.rita, id)).slice(-3)).toEqual(['PARTIALLY_RECEIVED', 'PARTIALLY_RECEIVED', 'PARTIALLY_RECEIVED']);
    await receive(w.rita, id, [{ lineItemId: line!.id, quantity: 1 }]);
    expect(types(await history(w.rita, id)).slice(-2)).toEqual(['PARTIALLY_RECEIVED', 'RECEIVED']);
  });

  it('the receiving approver (orderer) is recorded as the actor of the receipt event', async () => {
    const id = await createApprovedReq(w.rita, w.alan, 'alan@example.com', { lineItems: [{ itemName: 'Box', quantity: 2, unitPrice: '1.00' }] });
    await orderIt(w.alan, id);
    const [line] = await linesOf(w.rita, id);
    await receive(w.alan, id, [{ lineItemId: line!.id, quantity: 1 }]);
    const event = (await fullAuditEvents(id)).at(-1)!;
    expect(event).toMatchObject({ eventType: 'PARTIALLY_RECEIVED', actorId: w.ids.alan, actorRole: 'APPROVER' });
  });
});

describe('edits', () => {
  it('records only what really changed; a no-op save is not history', async () => {
    const draft = await createDraft(w.rita);
    const same = await w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Laptops for the design team', priority: 'HIGH', neededBy: '2099-12-31' });
    expect(same.status).toBe(200);
    expect(types(await fullAuditEvents(draft.id))).toEqual(['CREATED']);
  });

  it('summarises a line-item replacement (count and total) and detects an unchanged replacement', async () => {
    const draft = await createDraft(w.rita);
    const unchanged = validPayload().lineItems;
    await w.rita.patch(`/api/requisitions/${draft.id}`).send({ lineItems: unchanged });
    expect(types(await fullAuditEvents(draft.id))).toEqual(['CREATED']);

    await w.rita.put(`/api/requisitions/${draft.id}`).send({ lineItems: [{ itemName: 'Monitor', quantity: 2, unitPrice: '300.00' }] });
    const edit = (await fullAuditEvents(draft.id)).at(-1)!;
    expect(edit.eventType).toBe('EDITED');
    expect(edit.details).toEqual({ changedFields: ['lineItems'], changes: { lineItems: { from: { count: 2, totalAmount: 4348.47 }, to: { count: 1, totalAmount: 600 } } } });
  });

  it('a rejected edit (validation, not owner, not a draft) writes no event', async () => {
    const draft = await createDraft(w.rita);
    expect((await w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'x' })).status).toBe(400);
    expect((await w.sam.patch(`/api/requisitions/${draft.id}`).send({ title: 'Hijacked title' })).status).toBe(404);
    await w.rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect((await w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Too late title' })).status).toBe(409);
    expect(types(await fullAuditEvents(draft.id))).toEqual(['CREATED', 'SUBMITTED']);
  });

  it('an edit that fails inside the transaction rolls its event back with it (foreign line id)', async () => {
    const draft = await createDraft(w.rita);
    const res = await w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Changed title', lineItems: [{ id: '11111111-1111-4111-8111-111111111111', itemName: 'X', quantity: 1, unitPrice: '1.00' }] });
    expect(res.status).toBe(400);
    expect(types(await fullAuditEvents(draft.id))).toEqual(['CREATED']);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } })).title).toBe('Laptops for the design team');
  });
});

describe('failures never leave history behind', () => {
  it('a refused submit (no lines) writes no SUBMITTED event', async () => {
    const draft = await createDraft(w.rita, { lineItems: [] });
    expect((await w.rita.post(`/api/requisitions/${draft.id}/submit`).send()).status).toBe(400);
    expect(types(await fullAuditEvents(draft.id))).toEqual(['CREATED']);
  });

  it('a refused creation writes nothing at all', async () => {
    expect((await w.rita.post('/api/requisitions').send({ title: 'x' })).status).toBe(400);
    expect(await prisma.requisitionAuditEvent.count()).toBe(0);
  });

  it('a refused receipt (over-receiving) writes no event and no receipt', async () => {
    const id = await createApprovedReq(w.rita, w.alan, 'alan@example.com', { lineItems: [{ itemName: 'Box', quantity: 2, unitPrice: '1.00' }] });
    await orderIt(w.alan, id);
    const [line] = await linesOf(w.rita, id);
    const before = (await fullAuditEvents(id)).length;
    expect((await receive(w.rita, id, [{ lineItemId: line!.id, quantity: 3 }])).status).toBe(409);
    expect((await fullAuditEvents(id)).length).toBe(before);
    expect(await prisma.requisitionReceipt.count({ where: { requisitionId: id } })).toBe(0);
  });

  it('a refused decision (unassigned approver) writes no event', async () => {
    const draft = await createDraft(w.rita);
    await w.rita.post(`/api/requisitions/${draft.id}/submit`).send();
    await w.rita.post(`/api/requisitions/${draft.id}/assign-approver`).send({ approverId: w.ids.alan });
    const before = (await fullAuditEvents(draft.id)).length;
    expect((await w.bea.post(`/api/requisitions/${draft.id}/approve`).send({})).status).toBe(403);
    expect((await w.bea.post(`/api/requisitions/${draft.id}/reject`).send({ reason: 'no' })).status).toBe(400);
    expect((await fullAuditEvents(draft.id)).length).toBe(before);
  });
});

describe('the timeline is permanent and visible to the right people', () => {
  it('new event types are append-only too (UPDATE and DELETE are rejected by the database)', async () => {
    const draft = await createDraft(w.rita);
    await w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'A different title' });
    const events = await fullAuditEvents(draft.id);
    for (const event of events) {
      await expect(prisma.requisitionAuditEvent.update({ where: { id: event.id }, data: { comment: 'tampered' } })).rejects.toThrow(/append-only/);
      await expect(prisma.requisitionAuditEvent.delete({ where: { id: event.id } })).rejects.toThrow(/append-only/);
    }
    await expect(prisma.requisition.delete({ where: { id: draft.id } })).rejects.toThrow();
    expect(await fullAuditEvents(draft.id)).toHaveLength(2);
  });

  it('keeps the actor name and role as they were when the event happened', async () => {
    const draft = await createDraft(w.rita);
    await prisma.user.update({ where: { id: w.ids.rita }, data: { name: 'Rita Renamed' } });
    await w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Another title' });
    const items = await history(w.rita, draft.id);
    expect(items.map((e) => e.actor.name)).toEqual(['Rita Requester', 'Rita Renamed']);
  });

  it('is visible to the owner and (once submitted) to approvers; drafts stay hidden from approvers and other requesters', async () => {
    const draft = await createDraft(w.rita);
    expect((await w.rita.get(HIST(draft.id))).status).toBe(200);
    expect((await w.alan.get(HIST(draft.id))).status).toBe(404);
    expect((await w.sam.get(HIST(draft.id))).status).toBe(404);
    await w.rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect((await w.alan.get(HIST(draft.id))).status).toBe(200);
    expect(types(await history(w.alan, draft.id))).toEqual(['CREATED', 'SUBMITTED']);
    expect((await w.sam.get(HIST(draft.id))).status).toBe(404);
  });

  it('events that share a millisecond keep their insertion order (seq tie-breaker)', async () => {
    const draft = await createDraft(w.rita);
    const t = new Date();
    const base = { requisitionId: draft.id, actorId: w.ids.rita, actorName: 'Rita Requester', actorRole: 'REQUESTER' as const, previousStatus: 'DRAFT' as const, newStatus: 'DRAFT' as const, createdAt: t };
    for (const comment of ['one', 'two', 'three']) await prisma.requisitionAuditEvent.create({ data: { ...base, eventType: 'EDITED', comment } });
    const edited = (await history(w.rita, draft.id)).filter((e) => e.eventType === 'EDITED');
    expect(edited.map((e) => e.comment)).toEqual(['one', 'two', 'three']);
  });

  it('old API fields are unchanged: every event still has the Module 3 shape, plus details', async () => {
    const draft = await createDraft(w.rita);
    const [event] = await history(w.rita, draft.id);
    expect(Object.keys(event!).sort()).toEqual(['actor', 'assignedApprover', 'comment', 'createdAt', 'details', 'eventType', 'id', 'newStatus', 'previousStatus', 'previousAssignedApprover'].sort());
    expect(await idOf('rita@example.com')).toBe(w.ids.rita);
  });
});
