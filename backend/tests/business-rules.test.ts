import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../src/generated/prisma/client';
import { prisma } from '../src/lib/prisma';
import { buildWorld, type World } from './helpers/module5';
import { createAssigned, createSubmitted, fullAuditEvents, singleLine } from './helpers/approval';
import { createDraft } from './helpers/requisition';
import { createApprovedReq, createOrderedReq, linesOf, orderIt, receive } from './helpers/receiving';
import { dayOffset, noonUtc, orderedWithDates } from './helpers/module6';

const clock = vi.hoisted(() => ({ now: null as Date | null }));
vi.mock('../src/utils/clock', () => ({
  currentTime: () => clock.now ?? new Date(),
  currentDateUtc: () => (clock.now ?? new Date()).toISOString().slice(0, 10),
}));

/**
 * The business rules of the whole workflow, checked across modules in one place (each rule is also covered in
 * depth by its own module's tests). Every refusal is also checked for SIDE EFFECTS: nothing changed, nothing logged.
 */
let w: World;
const R = (id: string) => `/api/requisitions/${id}`;
const stored = (id: string) => prisma.requisition.findUniqueOrThrow({ where: { id } });
const snapshot = async (id: string) => {
  const r = await stored(id);
  return { status: r.status, updatedAt: r.updatedAt.toISOString(), events: await prisma.requisitionAuditEvent.count({ where: { requisitionId: id } }), receipts: await prisma.requisitionReceipt.count({ where: { requisitionId: id } }) };
};

beforeEach(async () => {
  clock.now = null;
  w = await buildWorld();
});

describe('ownership', () => {
  it('only a REQUESTER raises requisitions; only the owner edits / submits / archives / restores', async () => {
    expect((await w.alan.post('/api/requisitions').send({ title: 'Approver raising one', lineItems: [{ itemName: 'x', quantity: 1, unitPrice: '1.00' }] })).status).toBe(403);
    const draft = await createDraft(w.rita);
    const before = await snapshot(draft.id);
    for (const [verb, path, body] of [['patch', '', { title: 'Hijacked draft title' }], ['post', '/submit', {}], ['post', '/archive', {}], ['post', '/restore', {}]] as const) {
      // another requester cannot see it at all: 404 (ids cannot be probed)
      const res = await w.sam[verb](`${R(draft.id)}${path}`).send(body);
      expect(res.status, `${verb} ${path}`).toBe(404);
    }
    expect(await snapshot(draft.id)).toEqual(before);

    // an approver who can see a SUBMITTED requisition but does not own it gets 403 on owner-only actions
    const sub = await createSubmitted(w.rita);
    for (const [verb, path, body] of [['patch', '', { title: 'Approver editing it' }], ['post', '/submit', {}], ['post', '/archive', {}], ['post', '/restore', {}]] as const) {
      const res = await w.alan[verb](`${R(sub.id)}${path}`).send(body);
      expect([403]).toContain(res.status);
      expect(res.body.code).toBe('NOT_REQUISITION_OWNER');
    }
  });

  it('only the owner or the CURRENT approver assigns / re-assigns', async () => {
    const sub = await createSubmitted(w.rita);
    const assign = (c: World['rita'], approverId: string) => c.post(`${R(sub.id)}/assign-approver`).send({ approverId });
    expect((await assign(w.sam, w.ids.alan)).status).toBe(404);
    expect((await assign(w.bea, w.ids.alan)).status).toBe(403);
    expect((await assign(w.rita, w.ids.alan)).status).toBe(200);
    expect((await assign(w.bea, w.ids.bea)).status).toBe(403); // still not theirs
    expect((await assign(w.alan, w.ids.bea)).status).toBe(200); // hand-over by the current approver
    expect((await stored(sub.id)).assignedApproverId).toBe(w.ids.bea);
  });

  it('only the assigned approver decides: not another approver, not the requester', async () => {
    const req = await createAssigned(w.rita, 'alan@example.com');
    const before = await snapshot(req.id);
    expect((await w.bea.post(`${R(req.id)}/approve`).send({})).body.code).toBe('NOT_ASSIGNED_APPROVER');
    expect((await w.bea.post(`${R(req.id)}/reject`).send({ reason: 'Not mine to reject' })).body.code).toBe('NOT_ASSIGNED_APPROVER');
    expect((await w.rita.post(`${R(req.id)}/approve`).send({})).body.code).toBe('FORBIDDEN');
    expect((await w.rita.post(`${R(req.id)}/reject`).send({ reason: 'My own requisition' })).body.code).toBe('FORBIDDEN');
    expect(await snapshot(req.id)).toEqual(before);
  });

  it('ordering is for approvers; receiving only for the owner or the orderer; dates and alerts per role', async () => {
    const approved = await createApprovedReq(w.rita, w.alan, 'alan@example.com');
    expect((await orderIt(w.rita, approved)).status).toBe(403);
    expect((await orderIt(w.alan, approved)).status).toBe(200);
    const [line] = await linesOf(w.rita, approved);
    const items = [{ lineItemId: line!.id, quantity: 1 }];
    expect((await receive(w.sam, approved, items)).status).toBe(404);
    expect((await receive(w.bea, approved, items)).body.code).toBe('NOT_AUTHORIZED_TO_RECEIVE');
    expect((await receive(w.rita, approved, items)).status).toBe(201);
    expect((await receive(w.alan, approved, items)).status).toBe(201);

    expect((await w.rita.post(`/api/alerts/overdue-deliveries/${approved}/dismiss`).send({})).body.code).toBe('FORBIDDEN');
    expect((await w.rita.patch(`${R(approved)}/delivery-dates`).send({ expectedDeliveryDate: dayOffset(9) })).body.code).toBe('NOT_AUTHORIZED_TO_CHANGE_DELIVERY_DATE');
  });

  it('clients cannot set server-owned fields (status, totals, requester, decision, order, revision)', async () => {
    const draft = await createDraft(w.rita);
    for (const field of ['status', 'totalAmount', 'requesterId', 'assignedApproverId', 'decidedById', 'orderedById', 'receivedAt', 'archivedAt', 'dueDateRevision']) {
      const res = await w.rita.patch(R(draft.id)).send({ [field]: field === 'totalAmount' ? 1 : 'APPROVED' });
      expect(res.status, field).toBe(400);
    }
    expect((await stored(draft.id)).status).toBe('DRAFT');
    expect((await w.rita.post('/api/auth/register').send({ name: 'Eve Evil', email: 'eve@example.com', password: 'Str0ngPassw0rd', role: 'APPROVER' })).status).toBe(400);
  });
});

describe('approval limits', () => {
  it('assignment: an approver whose limit is below the total cannot be assigned, equal is fine, and the eligible list agrees', async () => {
    const exactly = await createSubmitted(w.rita, singleLine('25000.50'));
    const above = await createSubmitted(w.rita, singleLine('25000.51'));
    expect((await w.rita.post(`${R(exactly.id)}/assign-approver`).send({ approverId: w.ids.alan })).status).toBe(200);
    const refused = await w.rita.post(`${R(above.id)}/assign-approver`).send({ approverId: w.ids.alan });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('APPROVER_LIMIT_INSUFFICIENT');
    expect((await stored(above.id)).assignedApproverId).toBeNull();
    const eligible = (await w.rita.get(`${R(above.id)}/eligible-approvers`)).body.data.map((a: { id: string }) => a.id);
    expect(eligible).toEqual([w.ids.bea]);
  });

  it('decision: the limit is read when approving — lowered after assignment blocks approval but never a rejection', async () => {
    const req = await createAssigned(w.rita, 'alan@example.com', singleLine('20000.00'));
    await prisma.user.update({ where: { id: w.ids.alan }, data: { approvalLimit: new Prisma.Decimal('19999.99') } });
    const before = await snapshot(req.id);
    const res = await w.alan.post(`${R(req.id)}/approve`).send({});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('APPROVAL_LIMIT_EXCEEDED');
    expect(await snapshot(req.id)).toEqual(before);
    expect((await w.alan.post(`${R(req.id)}/reject`).send({ reason: 'Above my limit, declining' })).status).toBe(200);
  });

  it('bulk approval applies the limit per item and never approves the over-limit one', async () => {
    const ok = await createAssigned(w.rita, 'alan@example.com', singleLine('100.00', 'Small purchase'));
    const big = await createSubmitted(w.rita, singleLine('90000.00', 'Large purchase'));
    await prisma.requisition.update({ where: { id: big.id }, data: { assignedApproverId: w.ids.alan, assignedAt: new Date() } }); // bypass the assignment check on purpose
    const res = await w.alan.post('/api/requisitions/bulk-approve').send({ ids: [ok.id, big.id] });
    expect(res.status).toBe(200);
    expect(res.body.data.results.map((r: { success: boolean; error?: { code: string } }) => r.success || r.error?.code)).toEqual([true, 'APPROVAL_LIMIT_EXCEEDED']);
    expect((await stored(big.id)).status).toBe('SUBMITTED');
  });

  it('an approver cannot approve their own requisition even with a huge limit (legacy approver-owned row)', async () => {
    const row = await prisma.requisition.create({
      data: { title: 'Approver-owned', requesterId: w.ids.bea, status: 'SUBMITTED', submittedAt: new Date(), totalAmount: '10.00', assignedApproverId: w.ids.bea, assignedAt: new Date() },
    });
    const res = await w.bea.post(`${R(row.id)}/approve`).send({});
    expect(res.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
  });
});

describe('rejection reasons', () => {
  it.each([['missing', {}], ['empty', { reason: '' }], ['blank', { reason: '    ' }], ['two characters', { reason: 'no' }], ['not text', { reason: 12345 }], ['comment instead of reason', { comment: 'Too expensive for now' }]])(
    'refuses a rejection with a %s reason (400) and changes nothing',
    async (_label, body) => {
      const req = await createAssigned(w.rita, 'alan@example.com');
      const before = await snapshot(req.id);
      const res = await w.alan.post(`${R(req.id)}/reject`).send(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(await snapshot(req.id)).toEqual(before);
    },
  );

  it('stores the trimmed reason on the requisition AND in the permanent timeline, visible to the requester', async () => {
    const req = await createAssigned(w.rita, 'alan@example.com');
    expect((await w.alan.post(`${R(req.id)}/reject`).send({ reason: '  Please get a second quote  ' })).status).toBe(200);
    expect((await stored(req.id)).decisionComment).toBe('Please get a second quote');
    const rejected = (await w.rita.get(`${R(req.id)}/history`)).body.data.items.find((e: { eventType: string }) => e.eventType === 'REJECTED');
    expect(rejected).toMatchObject({ comment: 'Please get a second quote', actor: { id: w.ids.alan } });
  });

  it('the database refuses a REJECTED row or event without a real reason, whoever writes it', async () => {
    const req = await createAssigned(w.rita, 'alan@example.com');
    await expect(
      prisma.requisition.update({ where: { id: req.id }, data: { status: 'REJECTED', decidedAt: new Date(), decidedById: w.ids.alan, decisionComment: null } }),
    ).rejects.toThrow(/rejection_reason_chk/);
    await expect(
      prisma.requisitionAuditEvent.create({ data: { requisitionId: req.id, eventType: 'REJECTED', actorId: w.ids.alan, actorName: 'Alan', actorRole: 'APPROVER', previousStatus: 'SUBMITTED', newStatus: 'REJECTED', comment: '  ' } }),
    ).rejects.toThrow(/rejection_reason_chk/);
    expect((await stored(req.id)).status).toBe('SUBMITTED');
  });

  it('a rejected requisition is final: no re-approve, no order, no receive, no edit, no re-submit', async () => {
    const req = await createAssigned(w.rita, 'alan@example.com');
    await w.alan.post(`${R(req.id)}/reject`).send({ reason: 'Not approved at this time' });
    const before = await snapshot(req.id);
    expect((await w.alan.post(`${R(req.id)}/approve`).send({})).body.code).toBe('REQUISITION_NOT_SUBMITTED');
    expect((await orderIt(w.alan, req.id)).body.code).toBe('REQUISITION_NOT_APPROVED');
    expect((await w.rita.patch(R(req.id)).send({ title: 'Edit after rejection' })).body.code).toBe('REQUISITION_NOT_DRAFT');
    expect((await w.rita.post(`${R(req.id)}/submit`).send()).body.code).toBe('REQUISITION_NOT_DRAFT');
    expect(await snapshot(req.id)).toEqual(before);
  });
});

describe('receiving constraints', () => {
  const twoUnits = { lineItems: [{ itemName: 'Box', quantity: 2, unitPrice: '5.00' }] };

  it('nothing can be received before the order, or after completion', async () => {
    const approved = await createApprovedReq(w.rita, w.alan, 'alan@example.com', twoUnits);
    const [line] = await linesOf(w.rita, approved);
    expect((await receive(w.rita, approved, [{ lineItemId: line!.id, quantity: 1 }])).body.code).toBe('REQUISITION_NOT_ORDERED');
    await orderIt(w.alan, approved);
    expect((await receive(w.rita, approved, [{ lineItemId: line!.id, quantity: 2 }])).status).toBe(201);
    expect((await receive(w.rita, approved, [{ lineItemId: line!.id, quantity: 1 }])).body.code).toBe('REQUISITION_ALREADY_RECEIVED');
  });

  it('quantity must be positive, within what is outstanding, and for a line of THIS requisition; invalid deliveries are all-or-nothing', async () => {
    const id = await createOrderedReq(w.rita, w.alan, 'alan@example.com', { lineItems: [{ itemName: 'Box', quantity: 2, unitPrice: '5.00' }, { itemName: 'Lid', quantity: 2, unitPrice: '1.00' }] });
    const other = await createOrderedReq(w.rita, w.alan, 'alan@example.com', twoUnits);
    const [box, lid] = await linesOf(w.rita, id);
    const [foreign] = await linesOf(w.rita, other);
    const before = await snapshot(id);

    for (const quantity of [0, -1, '0.000', 'abc', '1.0001']) {
      expect((await receive(w.rita, id, [{ lineItemId: box!.id, quantity }])).status, String(quantity)).toBe(400);
    }
    expect((await receive(w.rita, id, [{ lineItemId: box!.id, quantity: 3 }])).body.code).toBe('RECEIVED_QUANTITY_EXCEEDS_ORDERED');
    expect((await receive(w.rita, id, [{ lineItemId: foreign!.id, quantity: 1 }])).body.code).toBe('INVALID_LINE_ITEM');
    // one good line + one bad line: the good one is NOT recorded
    expect((await receive(w.rita, id, [{ lineItemId: box!.id, quantity: 1 }, { lineItemId: lid!.id, quantity: 5 }])).status).toBe(409);
    expect(await snapshot(id)).toEqual(before);
    expect((await linesOf(w.rita, id)).map((l) => l.receivedQuantity)).toEqual([0, 0]);
  });

  it('the requisition becomes RECEIVED only when EVERY line is complete', async () => {
    const id = await createOrderedReq(w.rita, w.alan, 'alan@example.com', { lineItems: [{ itemName: 'Box', quantity: 2, unitPrice: '5.00' }, { itemName: 'Lid', quantity: 2, unitPrice: '1.00' }] });
    const [box, lid] = await linesOf(w.rita, id);
    await receive(w.rita, id, [{ lineItemId: box!.id, quantity: 2 }]);
    expect((await stored(id)).status).toBe('ORDERED');
    await receive(w.rita, id, [{ lineItemId: lid!.id, quantity: 2 }]);
    expect((await stored(id)).status).toBe('RECEIVED');
  });

  it('a received date in the future or before the order is refused; the same idempotency key cannot record a delivery twice', async () => {
    const id = await createOrderedReq(w.rita, w.alan, 'alan@example.com', twoUnits);
    const [line] = await linesOf(w.rita, id);
    const items = [{ lineItemId: line!.id, quantity: 1 }];
    expect((await receive(w.rita, id, items, { receivedAt: new Date(Date.now() + 3_600_000).toISOString() })).status).toBe(400);
    expect((await receive(w.rita, id, items, { receivedAt: '2000-01-01T00:00:00Z' })).status).toBe(400);
    expect((await receive(w.rita, id, items, { idempotencyKey: 'delivery-0001' })).status).toBe(201);
    expect((await receive(w.rita, id, items, { idempotencyKey: 'delivery-0001' })).body.code).toBe('DUPLICATE_RECEIPT');
    expect((await linesOf(w.rita, id))[0]!.receivedQuantity).toBe(1);
  });

  it('the database is the last line of defence: over-receiving and receiving an unordered requisition are impossible even by direct writes', async () => {
    const id = await createOrderedReq(w.rita, w.alan, 'alan@example.com', twoUnits);
    const [line] = await linesOf(w.rita, id);
    await expect(prisma.requisitionLineItem.update({ where: { id: line!.id }, data: { receivedQuantity: new Prisma.Decimal('2.001') } })).rejects.toThrow(/received_quantity_chk/);
    const approved = await createApprovedReq(w.rita, w.alan, 'alan@example.com');
    await expect(
      prisma.requisitionReceipt.create({ data: { requisitionId: approved, receivedById: w.ids.rita, receiverName: 'Rita', receiverRole: 'REQUESTER', receivedAt: new Date() } }),
    ).rejects.toThrow(/ORDERED/);
  });
});

describe('lifecycle integrity: no state can be skipped or revisited', () => {
  it('walks every illegal transition and finds each refused with no side effects', async () => {
    const draft = await createDraft(w.rita);
    const submitted = await createSubmitted(w.rita);
    const approved = await createApprovedReq(w.rita, w.alan, 'alan@example.com');
    const attempts: Array<[string, () => Promise<{ status: number; body: { code?: string } }>, string]> = [
      ['approve a draft', () => w.alan.post(`${R(draft.id)}/approve`).send({}), 'NOT_FOUND'],
      ['order a submitted requisition', () => orderIt(w.alan, submitted.id), 'REQUISITION_NOT_APPROVED'],
      ['approve an unassigned requisition', () => w.alan.post(`${R(submitted.id)}/approve`).send({}), 'NOT_ASSIGNED_APPROVER'],
      ['assign an approver to an approved requisition', () => w.rita.post(`${R(approved)}/assign-approver`).send({ approverId: w.ids.bea }), 'REQUISITION_NOT_SUBMITTED'],
      ['edit an approved requisition', () => w.rita.patch(R(approved)).send({ title: 'Edit after approval' }), 'REQUISITION_NOT_DRAFT'],
      ['archive an approved requisition', () => w.rita.post(`${R(approved)}/archive`).send(), 'REQUISITION_NOT_DRAFT'],
      ['approve an approved requisition again', () => w.alan.post(`${R(approved)}/approve`).send({}), 'REQUISITION_NOT_SUBMITTED'],
      ['change delivery dates before ordering', () => w.rita.patch(`${R(approved)}/delivery-dates`).send({ neededBy: dayOffset(9) }), 'REQUISITION_NOT_ORDERED'],
    ];
    for (const [label, call, code] of attempts) {
      const res = await call();
      expect(res.status, label).toBeGreaterThanOrEqual(400);
      if (code !== 'NOT_FOUND') expect(res.body.code, label).toBe(code);
      else expect(res.status, label).toBe(404);
    }
    expect((await stored(draft.id)).status).toBe('DRAFT');
    expect((await stored(submitted.id)).status).toBe('SUBMITTED');
    expect((await stored(approved)).status).toBe('APPROVED');
  });

  it('the database refuses a decision recorded for the requester themselves', async () => {
    const req = await createAssigned(w.rita, 'alan@example.com');
    await expect(
      prisma.requisition.update({ where: { id: req.id }, data: { status: 'APPROVED', decidedAt: new Date(), decidedById: w.ids.rita } }),
    ).rejects.toThrow(/requisitions_decider_not_requester_chk/);
    expect((await stored(req.id)).status).toBe('SUBMITTED');
  });
});

describe('golden path: one requisition through the whole process, with its complete timeline and alert', () => {
  it('create -> edit -> submit -> assign -> re-assign -> approve -> order -> partial -> overdue alert -> dismiss -> date change -> alert again -> final receipt -> no alert', async () => {
    const draft = await createDraft(w.rita, { neededBy: dayOffset(30), lineItems: [{ itemName: 'Chair', quantity: 4, unitPrice: '100.00' }] });
    await w.rita.patch(R(draft.id)).send({ description: 'Ergonomic chairs' });
    await w.rita.post(`${R(draft.id)}/submit`).send();
    await w.rita.post(`${R(draft.id)}/assign-approver`).send({ approverId: w.ids.bea });
    await w.bea.post(`${R(draft.id)}/assign-approver`).send({ approverId: w.ids.alan, comment: 'You know this vendor' });
    expect((await w.alan.post(`${R(draft.id)}/approve`).send({ comment: 'Go ahead' })).status).toBe(200);
    expect((await orderIt(w.alan, draft.id, { purchaseOrderNumber: 'PO-GOLD', expectedDeliveryDate: dayOffset(7) })).status).toBe(200);
    const [chair] = await linesOf(w.rita, draft.id);
    expect((await receive(w.rita, draft.id, [{ lineItemId: chair!.id, quantity: 1 }])).status).toBe(201);

    clock.now = noonUtc(dayOffset(9));
    const alerts = (await w.alan.get('/api/alerts/overdue-deliveries')).body.data;
    expect(alerts.items).toHaveLength(1);
    expect(alerts.items[0]).toMatchObject({ requisitionId: draft.id, outstandingValue: 300, daysOverdue: 2 });
    expect((await w.alan.post(`/api/alerts/overdue-deliveries/${draft.id}/dismiss`).send({ comment: 'Chasing the vendor' })).status).toBe(200);
    expect((await w.alan.get('/api/alerts/overdue-deliveries')).body.data.items).toHaveLength(0);

    expect((await w.alan.patch(`${R(draft.id)}/delivery-dates`).send({ expectedDeliveryDate: dayOffset(12), comment: 'New ship date' })).status).toBe(200);
    clock.now = noonUtc(dayOffset(13));
    expect((await w.alan.get('/api/alerts/overdue-deliveries')).body.data.items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(12) });

    expect((await receive(w.rita, draft.id, [{ lineItemId: chair!.id, quantity: 3 }])).status).toBe(201);
    expect((await w.alan.get('/api/alerts/overdue-deliveries?status=all')).body.data.items).toHaveLength(0);

    const timeline = (await w.rita.get(`${R(draft.id)}/history`)).body.data.items as Array<{ eventType: string; actor: { id: string }; comment: string | null }>;
    expect(timeline.map((e) => e.eventType)).toEqual([
      'CREATED', 'EDITED', 'SUBMITTED', 'APPROVER_ASSIGNED', 'APPROVER_ASSIGNED', 'APPROVED', 'ORDERED', 'PARTIALLY_RECEIVED', 'ALERT_DISMISSED', 'DELIVERY_DATE_CHANGED', 'RECEIVED',
    ]);
    expect(timeline.map((e) => e.actor.id)).toEqual([w.ids.rita, w.ids.rita, w.ids.rita, w.ids.rita, w.ids.bea, w.ids.alan, w.ids.alan, w.ids.rita, w.ids.alan, w.ids.alan, w.ids.rita]);
    expect(timeline[4]!.comment).toBe('You know this vendor');
    expect(timeline[5]!.comment).toBe('Go ahead');
    expect((await fullAuditEvents(draft.id)).length).toBe(timeline.length);
    expect((await stored(draft.id)).status).toBe('RECEIVED');
  });
});

describe('an alert dismissal is never lost or duplicated by unrelated workflow', () => {
  it('re-reading alerts twice gives identical results (reads have no side effects)', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    clock.now = noonUtc(dayOffset(4));
    const first = (await w.alan.get('/api/alerts/overdue-deliveries?status=all')).body.data;
    const second = (await w.alan.get('/api/alerts/overdue-deliveries?status=all')).body.data;
    expect(second.items).toEqual(first.items);
    expect(await prisma.requisitionAlertDismissal.count({ where: { requisitionId: id } })).toBe(0);
  });
});
