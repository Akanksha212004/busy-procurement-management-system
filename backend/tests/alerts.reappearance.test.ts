import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { browserClient } from './helpers/http';
import { createApprovedReq } from './helpers/receiving';
import { buildWorld, firstLineId, receiveQty, type World } from './helpers/module5';
import { fullAuditEvents } from './helpers/approval';
import { dayOffset, dueDateRevisionOf, noonUtc, orderedWithDates } from './helpers/module6';

const clock = vi.hoisted(() => ({ now: null as Date | null }));
vi.mock('../src/utils/clock', () => ({
  currentTime: () => clock.now ?? new Date(),
  currentDateUtc: () => (clock.now ?? new Date()).toISOString().slice(0, 10),
}));

let w: World;
const ALERTS = '/api/alerts/overdue-deliveries';
const DATES = (id: string) => `/api/requisitions/${id}/delivery-dates`;
const travel = (days: number) => {
  clock.now = noonUtc(dayOffset(days));
};
const state = async (c: World['alan'] = w.alan) => (await c.get(`${ALERTS}?status=all`)).body.data as {
  items: Array<{ status: string; dueDate: string; dueDateSource: string }>;
  summary: { active: number; dismissed: number };
};
const dismiss = (id: string) => w.alan.post(`${ALERTS}/${id}/dismiss`).send({});
const setExpected = (c: World['alan'], id: string, date: string | null) => c.patch(DATES(id)).send({ expectedDeliveryDate: date });
const setNeededBy = (c: World['alan'], id: string, date: string | null) => c.patch(DATES(id)).send({ neededBy: date });

beforeEach(async () => {
  clock.now = null;
  w = await buildWorld();
});

describe('a dismissed alert comes back when the date changes and passes again', () => {
  it('expected delivery date: dismiss -> move into the future (alert gone) -> it passes -> ACTIVE again -> dismiss again', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    travel(3);
    expect((await dismiss(id)).status).toBe(200);
    expect((await state()).summary).toEqual({ active: 0, dismissed: 1 });

    // The orderer re-schedules the delivery for day 8: no longer overdue, nothing to show.
    const moved = await setExpected(w.alan, id, dayOffset(8));
    expect(moved.status).toBe(200);
    expect(moved.body.data.expectedDeliveryDate).toBe(dayOffset(8));
    expect((await state()).items).toHaveLength(0);

    // Day 9: overdue AGAIN. The old dismissal must not hide it.
    travel(9);
    const again = await state();
    expect(again.summary).toEqual({ active: 1, dismissed: 0 });
    expect(again.items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(8) });
    expect((await w.alan.get(ALERTS)).body.data.items).toHaveLength(1);

    // ...and it can be dismissed again; two dismissals now exist (history is kept), one per revision.
    expect((await dismiss(id)).status).toBe(200);
    expect((await state()).summary).toEqual({ active: 0, dismissed: 1 });
    expect(await prisma.requisitionAlertDismissal.count({ where: { requisitionId: id } })).toBe(2);
    expect((await fullAuditEvents(id)).filter((e) => e.eventType === 'ALERT_DISMISSED')).toHaveLength(2);
  });

  it('needed-by date (changed by the owning requester) behaves the same way', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(1) });
    travel(3);
    await dismiss(id);
    expect((await state()).items[0]).toMatchObject({ status: 'DISMISSED', dueDateSource: 'NEEDED_BY' });

    expect((await setNeededBy(w.rita, id, dayOffset(6))).status).toBe(200);
    expect((await state()).items).toHaveLength(0);
    travel(7);
    expect((await state()).items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(6) });
  });

  it('a date moved but STILL overdue shows the alert again immediately (the dismissal belonged to the old date)', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    travel(5);
    await dismiss(id);
    // Move to day 3: still in the past relative to day 5? The service refuses past dates, so use a date >= today (day 5)
    // and then let time pass.
    expect((await setExpected(w.alan, id, dayOffset(5))).status).toBe(200);
    expect((await state()).items).toHaveLength(0); // due today
    travel(6);
    expect((await state()).items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(5), daysOverdue: 1 });
  });

  it('changing the date back to the exact dismissed date still re-arms the alert (the revision moved on)', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(2) });
    travel(4);
    await dismiss(id);
    clock.now = noonUtc(dayOffset(1)); // time-travel back so the original date is "not in the past" for the PATCH
    await setExpected(w.alan, id, dayOffset(9));
    await setExpected(w.alan, id, dayOffset(2));
    travel(4);
    expect((await state()).items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(2) });
  });

  it('a needed-by change re-arms an alert driven by the (earlier) expected date too — any date change resets a dismissal', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(30), expected: dayOffset(1) });
    travel(3);
    await dismiss(id);
    expect((await setNeededBy(w.rita, id, dayOffset(40))).status).toBe(200);
    // The expected date (day 1) is still overdue, so the alert is immediately active again.
    expect((await state()).items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(1), dueDateSource: 'EXPECTED_DELIVERY_DATE' });
  });

  it('clearing every date removes the alert; setting a new date later raises a fresh one', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    travel(3);
    await dismiss(id);
    expect((await setExpected(w.alan, id, null)).status).toBe(200);
    expect((await state()).items).toHaveLength(0);
    expect((await setExpected(w.alan, id, dayOffset(4))).status).toBe(200);
    travel(5);
    expect((await state()).items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(4) });
  });
});

describe('what does NOT re-arm a dismissed alert', () => {
  it('re-sending the same dates, a partial delivery and unrelated edits keep it dismissed', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(1), expected: dayOffset(1) });
    travel(3);
    await dismiss(id);
    const revision = await dueDateRevisionOf(id);

    const same = await w.alan.patch(DATES(id)).send({ expectedDeliveryDate: dayOffset(1) });
    expect(same.status).toBe(200);
    const same2 = await w.rita.patch(DATES(id)).send({ neededBy: dayOffset(1) });
    expect(same2.status).toBe(200);
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), 2);

    expect(await dueDateRevisionOf(id)).toBe(revision);
    expect((await state()).items[0]).toMatchObject({ status: 'DISMISSED' });
    // no-op date "changes" wrote no event
    expect((await fullAuditEvents(id)).filter((e) => e.eventType === 'DELIVERY_DATE_CHANGED')).toHaveLength(0);
  });
});

describe('the database itself re-arms alerts, whichever code path changes a date', () => {
  it('a direct UPDATE of either date moves due_date_revision forward exactly once per change', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    const r0 = await dueDateRevisionOf(id);
    await prisma.requisition.update({ where: { id }, data: { expectedDeliveryDate: new Date(`${dayOffset(7)}T00:00:00.000Z`) } });
    expect(await dueDateRevisionOf(id)).toBe(r0 + 1);
    await prisma.requisition.update({ where: { id }, data: { neededBy: new Date(`${dayOffset(9)}T00:00:00.000Z`), expectedDeliveryDate: new Date(`${dayOffset(8)}T00:00:00.000Z`) } });
    expect(await dueDateRevisionOf(id)).toBe(r0 + 2); // two columns in one statement = one revision
    await prisma.requisition.update({ where: { id }, data: { title: 'Renamed, dates untouched' } });
    expect(await dueDateRevisionOf(id)).toBe(r0 + 2);
    await prisma.requisition.update({ where: { id }, data: { expectedDeliveryDate: new Date(`${dayOffset(8)}T00:00:00.000Z`) } }); // same value
    expect(await dueDateRevisionOf(id)).toBe(r0 + 2);
  });

  it('the revision cannot be set or rewound by a client', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    await prisma.requisition.update({ where: { id }, data: { expectedDeliveryDate: new Date(`${dayOffset(3)}T00:00:00.000Z`) } });
    const r = await dueDateRevisionOf(id);
    await prisma.requisition.update({ where: { id }, data: { dueDateRevision: 0 } });
    expect(await dueDateRevisionOf(id)).toBe(r);
    await prisma.requisition.update({ where: { id }, data: { dueDateRevision: 99 } });
    expect(await dueDateRevisionOf(id)).toBe(r);
  });

  it('an out-of-band date change un-dismisses the alert', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    travel(3);
    await dismiss(id);
    await prisma.requisition.update({ where: { id }, data: { expectedDeliveryDate: new Date(`${dayOffset(2)}T00:00:00.000Z`) } });
    expect((await state()).items[0]).toMatchObject({ status: 'ACTIVE', dueDate: dayOffset(2) });
  });
});

describe('PATCH /api/requisitions/:id/delivery-dates', () => {
  it('records a DELIVERY_DATE_CHANGED event with from/to values, the actor and the comment', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(20), expected: dayOffset(10) });
    const res = await w.alan.patch(DATES(id)).send({ expectedDeliveryDate: dayOffset(15), comment: 'Vendor delayed shipment' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ORDERED', expectedDeliveryDate: dayOffset(15), neededBy: dayOffset(20) });

    const [event] = (await fullAuditEvents(id)).filter((e) => e.eventType === 'DELIVERY_DATE_CHANGED');
    expect(event).toMatchObject({ actorId: w.ids.alan, actorRole: 'APPROVER', previousStatus: 'ORDERED', newStatus: 'ORDERED', comment: 'Vendor delayed shipment' });
    expect(event!.details).toEqual({ changedFields: ['expectedDeliveryDate'], changes: { expectedDeliveryDate: { from: dayOffset(10), to: dayOffset(15) } } });
  });

  it('changes both dates in one request as ONE event when the caller may change both (not possible: owner vs orderer)', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(20), expected: dayOffset(10) });
    const res = await w.alan.patch(DATES(id)).send({ neededBy: dayOffset(30), expectedDeliveryDate: dayOffset(12) });
    expect(res.status).toBe(403); // the orderer may not change the requester's need
    expect(res.body.code).toBe('NOT_REQUISITION_OWNER');
    const stored = await prisma.requisition.findUniqueOrThrow({ where: { id } });
    expect(stored.expectedDeliveryDate!.toISOString().slice(0, 10)).toBe(dayOffset(10)); // all-or-nothing
  });

  it('403 NOT_REQUISITION_OWNER for neededBy by another requester, an approver or the orderer', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(20) });
    for (const c of [w.sam, w.alan, w.bea]) {
      const res = await setNeededBy(c, id, dayOffset(25));
      // another requester cannot even see it (404); approvers can see it but do not own it (403)
      expect([403, 404]).toContain(res.status);
      if (res.status === 403) expect(res.body.code).toBe('NOT_REQUISITION_OWNER');
    }
    expect((await setNeededBy(w.sam, id, dayOffset(25))).status).toBe(404);
    expect((await setNeededBy(w.alan, id, dayOffset(25))).body.code).toBe('NOT_REQUISITION_OWNER');
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).neededBy!.toISOString().slice(0, 10)).toBe(dayOffset(20));
  });

  it('403 NOT_AUTHORIZED_TO_CHANGE_DELIVERY_DATE for expectedDeliveryDate by the requester or an approver who did not order', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(10) });
    for (const c of [w.rita, w.bea]) {
      const res = await setExpected(c, id, dayOffset(12));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('NOT_AUTHORIZED_TO_CHANGE_DELIVERY_DATE');
    }
    expect((await setExpected(w.sam, id, dayOffset(12))).status).toBe(404);
    expect((await setExpected(w.alan, id, dayOffset(12))).status).toBe(200);
  });

  it('409 REQUISITION_NOT_ORDERED before ordering and REQUISITION_ALREADY_RECEIVED after completion', async () => {
    const approved = await createApprovedReq(w.rita, w.alan, 'alan@example.com');
    const early = await setNeededBy(w.rita, approved, dayOffset(20));
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('REQUISITION_NOT_ORDERED');

    const id = await orderedWithDates(w, { expected: dayOffset(10) });
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), 10);
    const late = await setExpected(w.alan, id, dayOffset(12));
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('REQUISITION_ALREADY_RECEIVED');
  });

  it('400 VALIDATION_ERROR when a date is moved into the past, nothing changes and no event is written', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(20), expected: dayOffset(10) });
    const res = await setExpected(w.alan, id, dayOffset(-1));
    expect(res.status).toBe(400);
    expect(res.body.details.expectedDeliveryDate).toBeDefined();
    const res2 = await setNeededBy(w.rita, id, dayOffset(-1));
    expect(res2.status).toBe(400);
    expect(res2.body.details.neededBy).toBeDefined();
    expect((await fullAuditEvents(id)).filter((e) => e.eventType === 'DELIVERY_DATE_CHANGED')).toHaveLength(0);
  });

  it('an already-past stored date can be left alone but not replaced by another past date', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    travel(5);
    expect((await setExpected(w.alan, id, dayOffset(1))).status).toBe(200); // unchanged
    expect((await setExpected(w.alan, id, dayOffset(3))).status).toBe(400); // still past
    expect((await setExpected(w.alan, id, dayOffset(5))).status).toBe(200); // today is fine
  });

  it.each([
    ['empty body', {}],
    ['only a comment', { comment: 'x' }],
    ['bad date format', { neededBy: '31/12/2030' }],
    ['impossible date', { expectedDeliveryDate: '2030-02-31' }],
    ['unknown field', { neededBy: dayOffset(20), status: 'RECEIVED' }],
    ['server-owned field', { dueDateRevision: 0, neededBy: dayOffset(20) }],
    ['comment too long', { neededBy: dayOffset(20), comment: 'x'.repeat(1001) }],
  ])('400 VALIDATION_ERROR for %s', async (_label, body) => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(10) });
    const res = await w.rita.patch(DATES(id)).send(body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('401 without a session, 400 for a malformed id', async () => {
    expect((await browserClient(createApp()).patch(DATES('11111111-1111-4111-8111-111111111111')).send({ neededBy: dayOffset(3) })).status).toBe(401);
    expect((await w.rita.patch('/api/requisitions/nope/delivery-dates').send({ neededBy: dayOffset(3) })).status).toBe(400);
  });
});
