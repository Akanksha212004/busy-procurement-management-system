import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { auditEvents, createAssigned, createSubmitted, idOf } from './helpers/approval';
import { createApprovedReq, createOrderedReq, linesOf, orderIt, receive } from './helpers/receiving';
import { createDraft, signIn, type Client } from './helpers/requisition';
import { browserClient } from './helpers/http';
import { createApp } from '../src/app';

let rita: Client;
let rob: Client; // another requester
let alan: Client;
let bella: Client;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeRequester('rob@example.com');
  await makeApprover('alan@example.com');
  await makeApprover('bella@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  rob = await signIn('rob@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  bella = await signIn('bella@example.com', APPROVER_PASSWORD);
});

describe('POST /api/requisitions/:id/order', () => {
  it('marks an APPROVED requisition as ORDERED and stores the order details', async () => {
    const id = await createApprovedReq(rita, alan, 'alan@example.com');
    const before = Date.now();
    const res = await orderIt(alan, id, { purchaseOrderNumber: ' PO-7788 ', expectedDeliveryDate: '2099-06-30', notes: ' Net 30, deliver to dock 2 ' });
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.status).toBe('ORDERED');
    expect(d.purchaseOrderNumber).toBe('PO-7788');
    expect(d.expectedDeliveryDate).toBe('2099-06-30');
    expect(d.orderNotes).toBe('Net 30, deliver to dock 2');
    expect(d.orderedBy).toMatchObject({ id: await idOf('alan@example.com'), name: 'Alan Approver' });
    expect(new Date(d.orderedAt).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(d.receivedAt).toBeNull();
    // Line items expose receiving progress, all zero at this point.
    expect(d.lineItems.every((l: { receivedQuantity: number; outstandingQuantity: number; quantity: number }) => l.receivedQuantity === 0 && l.outstandingQuantity === l.quantity)).toBe(true);
    // Approval metadata is preserved.
    expect(d.decidedBy.name).toBe('Alan Approver');

    const row = await prisma.requisition.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe('ORDERED');
    expect(row.orderedById).toBe(await idOf('alan@example.com'));
    expect(row.orderedAt).not.toBeNull();
  });

  it('works with no body fields at all and leaves the optional details null', async () => {
    const id = await createApprovedReq(rita, alan, 'alan@example.com');
    const res = await orderIt(alan, id);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ORDERED', purchaseOrderNumber: null, expectedDeliveryDate: null, orderNotes: null });
  });

  it('is visible to the requester and in the status filter, and writes an ORDERED audit event', async () => {
    const id = await createApprovedReq(rita, alan, 'alan@example.com');
    await orderIt(alan, id, { notes: 'Placed by phone' });
    const get = await rita.get(`/api/requisitions/${id}`);
    expect(get.body.data.status).toBe('ORDERED');
    const list = await rita.get('/api/requisitions?status=ORDERED');
    expect(list.body.data.items.map((r: { id: string }) => r.id)).toEqual([id]);
    const events = await auditEvents(id);
    expect(events.map((e) => e.eventType)).toEqual(['APPROVER_ASSIGNED', 'APPROVED', 'ORDERED']);
    expect(events[2]).toMatchObject({ previousStatus: 'APPROVED', newStatus: 'ORDERED', comment: 'Placed by phone', actorName: 'Alan Approver' });
    const history = await rita.get(`/api/requisitions/${id}/history`);
    expect(history.body.data.items.at(-1).eventType).toBe('ORDERED');
  });

  it.each([
    ['DRAFT', async () => (await createDraft(rita)).id],
    ['SUBMITTED', async () => (await createSubmitted(rita)).id],
    ['assigned but undecided', async () => (await createAssigned(rita, 'alan@example.com')).id],
  ])('rejects ordering a %s requisition with 409 REQUISITION_NOT_APPROVED', async (_label, make) => {
    const id = await make();
    const res = await orderIt(alan, id);
    // A DRAFT is not visible to approvers at all, so that case is a 404; every other state is a 409.
    if (_label === 'DRAFT') {
      expect(res.status).toBe(404);
    } else {
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('REQUISITION_NOT_APPROVED');
    }
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).orderedAt).toBeNull();
  });

  it('rejects ordering a REJECTED requisition', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await alan.post(`/api/requisitions/${req.id}/reject`).send({ reason: 'Too expensive' });
    const res = await orderIt(alan, req.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_NOT_APPROVED');
  });

  it('rejects ordering twice: no second audit event, order details not overwritten', async () => {
    const id = await createApprovedReq(rita, alan, 'alan@example.com');
    expect((await orderIt(alan, id, { purchaseOrderNumber: 'PO-FIRST' })).status).toBe(200);
    const again = await orderIt(bella, id, { purchaseOrderNumber: 'PO-SECOND' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('REQUISITION_ALREADY_ORDERED');
    const row = await prisma.requisition.findUniqueOrThrow({ where: { id } });
    expect(row.purchaseOrderNumber).toBe('PO-FIRST');
    expect(row.orderedById).toBe(await idOf('alan@example.com'));
    expect((await auditEvents(id)).filter((e) => e.eventType === 'ORDERED')).toHaveLength(1);
  });

  it('rejects ordering a fully RECEIVED requisition', async () => {
    const id = await createOrderedReq(rita, alan, 'alan@example.com', { lineItems: [{ itemName: 'Pen', quantity: 2, unitPrice: '1.00' }] });
    const [line] = await linesOf(rita, id);
    expect((await receive(rita, id, [{ lineItemId: line!.id, quantity: 2 }])).status).toBe(201);
    const res = await orderIt(alan, id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_ALREADY_ORDERED');
  });

  it('is APPROVER-only: a requester (even the owner) gets 403, an anonymous caller 401', async () => {
    const id = await createApprovedReq(rita, alan, 'alan@example.com');
    const owner = await orderIt(rita, id);
    expect(owner.status).toBe(403);
    expect(owner.body.code).toBe('FORBIDDEN');
    const anon = await orderIt(browserClient(createApp()), id);
    expect(anon.status).toBe(401);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('APPROVED');
  });

  it('returns 404 for an unknown id and 400 for a malformed id', async () => {
    expect((await orderIt(alan, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await orderIt(alan, 'not-a-uuid')).status).toBe(400);
  });

  it('validates the body: bad / past dates, over-long text and server-owned fields are 400', async () => {
    const id = await createApprovedReq(rita, alan, 'alan@example.com');
    const past = await orderIt(alan, id, { expectedDeliveryDate: '2000-01-01' });
    expect(past.status).toBe(400);
    expect(past.body.details.expectedDeliveryDate).toBeDefined();
    expect((await orderIt(alan, id, { expectedDeliveryDate: '2099-02-31' })).status).toBe(400);
    expect((await orderIt(alan, id, { purchaseOrderNumber: 'x'.repeat(101) })).status).toBe(400);
    expect((await orderIt(alan, id, { notes: 'x'.repeat(1001) })).status).toBe(400);
    const owned = await orderIt(alan, id, { orderedAt: '2020-01-01T00:00:00Z', status: 'RECEIVED' });
    expect(owned.status).toBe(400);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('APPROVED');
  });

  it('two simultaneous order requests: exactly one 200, the rest 409, one audit event', async () => {
    const id = await createApprovedReq(rita, alan, 'alan@example.com');
    const alan2 = await signIn('alan@example.com', APPROVER_PASSWORD);
    const results = await Promise.all([alan, alan2, bella, alan, alan2, bella].map((c, i) => orderIt(c, id, { purchaseOrderNumber: `PO-${i}` })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'REQUISITION_ALREADY_ORDERED')).toBe(true);
    expect((await auditEvents(id)).filter((e) => e.eventType === 'ORDERED')).toHaveLength(1);
    const winner = results.find((r) => r.status === 200)!;
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).purchaseOrderNumber).toBe(winner.body.data.purchaseOrderNumber);
  });
});
