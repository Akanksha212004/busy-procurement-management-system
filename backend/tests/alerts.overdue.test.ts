import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { isOverdueAlertRaised, listOverdueAlerts } from '../src/services/alert.service';
import { detailInclude } from '../src/services/requisition.service';
import { createApp } from '../src/app';
import { findSafeUserById } from '../src/services/user.service';
import { createApprovedReq } from './helpers/receiving';
import { rawRequest } from './helpers/http';
import { buildWorld, firstLineId, receiveQty, type World } from './helpers/module5';
import { createDraft } from './helpers/requisition';
import { createSubmitted } from './helpers/approval';
import { dayOffset, noonUtc, orderedWithDates } from './helpers/module6';

// A controllable "today" for the alert rules; nothing else in the app is affected.
const clock = vi.hoisted(() => ({ now: null as Date | null }));
vi.mock('../src/utils/clock', () => ({
  currentTime: () => clock.now ?? new Date(),
  currentDateUtc: () => (clock.now ?? new Date()).toISOString().slice(0, 10),
}));

let w: World;
const ALERTS = '/api/alerts/overdue-deliveries';
const list = async (c: World['rita'], query = '') => (await c.get(`${ALERTS}${query}`)).body.data;

beforeEach(async () => {
  clock.now = null;
  w = await buildWorld();
});

/** Moves "today" forward by `days` (the real order endpoint refuses past dates, so time travel is the honest way). */
const travel = (days: number) => {
  clock.now = noonUtc(dayOffset(days));
};

describe('which requisitions raise an overdue alert', () => {
  it('raises one when the expected delivery date has passed and goods are outstanding', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(2) });
    expect((await list(w.alan)).items).toHaveLength(0); // not yet overdue
    travel(3);
    const page = await list(w.alan);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      requisitionId: id,
      dueDate: dayOffset(2),
      dueDateSource: 'EXPECTED_DELIVERY_DATE',
      daysOverdue: 1,
      openLines: 1,
      outstandingValue: 100,
      status: 'ACTIVE',
      dismissal: null,
      expectedDeliveryDate: dayOffset(2),
      neededBy: null,
    });
    expect(page.items[0].lines).toEqual([
      expect.objectContaining({ itemName: 'Widget', orderedQuantity: 10, receivedQuantity: 0, outstandingQuantity: 10, unit: 'box' }),
    ]);
    expect(page.summary).toEqual({ active: 1, dismissed: 0 });
  });

  it('raises one when only the needed-by date has passed (no expected date)', async () => {
    await orderedWithDates(w, { neededBy: dayOffset(1) });
    travel(4);
    const [alert] = (await list(w.alan)).items;
    expect(alert).toMatchObject({ dueDate: dayOffset(1), dueDateSource: 'NEEDED_BY', daysOverdue: 3 });
  });

  it('uses the EARLIER of needed-by and expected delivery: a vendor promise later than the need still alerts on the need', async () => {
    await orderedWithDates(w, { neededBy: dayOffset(1), expected: dayOffset(10) });
    travel(2);
    expect((await list(w.alan)).items[0]).toMatchObject({ dueDate: dayOffset(1), dueDateSource: 'NEEDED_BY', neededBy: dayOffset(1), expectedDeliveryDate: dayOffset(10) });
  });

  it('uses the expected date when it is earlier than needed-by, and reports BOTH when they are equal', async () => {
    await orderedWithDates(w, { neededBy: dayOffset(10), expected: dayOffset(1), title: 'early promise' });
    await orderedWithDates(w, { neededBy: dayOffset(1), expected: dayOffset(1), title: 'same day' });
    travel(3);
    const items = (await list(w.alan)).items as Array<{ title: string; dueDateSource: string }>;
    expect(items.find((i) => i.title === 'early promise')?.dueDateSource).toBe('EXPECTED_DELIVERY_DATE');
    expect(items.find((i) => i.title === 'same day')?.dueDateSource).toBe('BOTH');
  });

  it('a requisition due TODAY is not overdue; the next day it is', async () => {
    await orderedWithDates(w, { expected: dayOffset(2) });
    travel(2);
    expect((await list(w.alan)).items).toHaveLength(0);
    travel(3);
    expect((await list(w.alan)).items).toHaveLength(1);
  });

  it('never alerts without any date', async () => {
    await orderedWithDates(w, {});
    travel(400);
    expect((await list(w.alan)).items).toHaveLength(0);
  });

  it('keeps alerting after a PARTIAL delivery, shrinking to the outstanding lines and value', async () => {
    const id = await orderedWithDates(w, {
      expected: dayOffset(1),
      lines: [
        { itemName: 'Pens', quantity: 10, unitPrice: '2.00' },
        { itemName: 'Paper', quantity: 4, unitPrice: '5.50' },
      ],
    });
    const pens = await firstLineId(w.rita, id);
    await receiveQty(w.rita, id, pens, 10); // Pens complete, Paper untouched
    travel(5);
    const [alert] = (await list(w.alan)).items;
    expect(alert).toMatchObject({ openLines: 1, outstandingValue: 22, daysOverdue: 4 });
    expect(alert.lines.map((l: { itemName: string }) => l.itemName)).toEqual(['Paper']);

    // a partial delivery of the remaining line reduces the outstanding value but the alert stays
    const paper = alert.lines[0].lineItemId;
    await receiveQty(w.rita, id, paper, 1);
    const [after] = (await list(w.alan)).items;
    expect(after).toMatchObject({ openLines: 1, outstandingValue: 16.5 });
    expect(after.lines[0]).toMatchObject({ receivedQuantity: 1, outstandingQuantity: 3 });
  });

  it('disappears once everything is received', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    travel(3);
    expect((await list(w.alan)).items).toHaveLength(1);
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), 10);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('RECEIVED');
    const page = await list(w.alan, '?status=all');
    expect(page.items).toHaveLength(0);
    expect(page.summary).toEqual({ active: 0, dismissed: 0 });
  });

  it('is not raised for drafts, submitted, approved or rejected requisitions even with past dates', async () => {
    const draft = await createDraft(w.rita);
    const submitted = await createSubmitted(w.rita);
    await prisma.requisition.updateMany({ where: { id: { in: [draft.id, submitted.id] } }, data: { neededBy: new Date(`${dayOffset(-5)}T00:00:00.000Z`) } });
    expect((await list(w.alan)).items).toHaveLength(0);
    expect((await list(w.rita)).items).toHaveLength(0);
  });

  it('SQL and the in-process rule agree for a matrix of dates / states', async () => {
    const dates: Array<[string | null, string | null]> = [
      [null, null], [dayOffset(-3), null], [null, dayOffset(-3)], [dayOffset(-3), dayOffset(5)], [dayOffset(5), dayOffset(-3)], [dayOffset(2), dayOffset(2)], [dayOffset(5), dayOffset(6)],
    ];
    const ids: string[] = [];
    for (const [neededBy, expected] of dates) {
      const id = await orderedWithDates(w, { neededBy: dayOffset(30), title: `m-${ids.length}` });
      await prisma.requisition.update({
        where: { id },
        data: { neededBy: neededBy ? new Date(`${neededBy}T00:00:00.000Z`) : null, expectedDeliveryDate: expected ? new Date(`${expected}T00:00:00.000Z`) : null },
      });
      ids.push(id);
    }
    const today = dayOffset(2);
    const listed = new Set((await listOverdueAlerts(await asUser('alan@example.com'), { status: 'all', page: 1, pageSize: 100 }, today)).items.map((i) => i.requisitionId));
    for (const id of ids) {
      const record = await prisma.requisition.findUniqueOrThrow({ where: { id }, include: detailInclude });
      expect(listed.has(id), `requisition ${record.title}`).toBe(isOverdueAlertRaised(record, today));
    }
    expect(listed.size).toBeGreaterThan(0);
    expect(listed.size).toBeLessThan(ids.length);
  });
});

async function asUser(email: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  return (await findSafeUserById(user.id))!;
}

describe('ordering, paging and filtering', () => {
  it('lists the most overdue first and pages with a stable total', async () => {
    const a = await orderedWithDates(w, { expected: dayOffset(3), title: 'a-3' });
    const b = await orderedWithDates(w, { expected: dayOffset(1), title: 'b-1' });
    const c = await orderedWithDates(w, { expected: dayOffset(2), title: 'c-2' });
    travel(10);
    const all = await list(w.alan);
    expect(all.items.map((i: { requisitionId: string }) => i.requisitionId)).toEqual([b, c, a]);
    expect(all.items.map((i: { daysOverdue: number }) => i.daysOverdue)).toEqual([9, 8, 7]);

    const p1 = await list(w.alan, '?pageSize=2&page=1');
    const p2 = await list(w.alan, '?pageSize=2&page=2');
    expect([...p1.items, ...p2.items].map((i: { requisitionId: string }) => i.requisitionId)).toEqual([b, c, a]);
    expect(p1).toMatchObject({ total: 3, totalPages: 2, page: 1, pageSize: 2 });
    expect(p2.items).toHaveLength(1);
  });

  it('filters by status and always reports both counts in the summary', async () => {
    const a = await orderedWithDates(w, { expected: dayOffset(1), title: 'will be dismissed' });
    await orderedWithDates(w, { expected: dayOffset(1), title: 'stays active' });
    travel(3);
    expect((await w.alan.post(`${ALERTS}/${a}/dismiss`).send({})).status).toBe(200);
    const active = await list(w.alan);
    const dismissed = await list(w.alan, '?status=dismissed');
    const all = await list(w.alan, '?status=all');
    expect(active.items.map((i: { title: string }) => i.title)).toEqual(['stays active']);
    expect(dismissed.items.map((i: { title: string }) => i.title)).toEqual(['will be dismissed']);
    expect(all.items).toHaveLength(2);
    for (const page of [active, dismissed, all]) expect(page.summary).toEqual({ active: 1, dismissed: 1 });
    expect([active.total, dismissed.total, all.total]).toEqual([1, 1, 2]);
  });
});

describe('who sees which alerts', () => {
  it('a requester sees only the alerts of their own requisitions; approvers see everyone\'s', async () => {
    const ritas = await orderedWithDates(w, { expected: dayOffset(1), title: 'rita order' });
    // Sam's order, approved by Alan and ordered by Alan
    const samsId = await createApprovedReq(w.sam, w.alan, 'alan@example.com', { title: 'sam order', neededBy: null });
    await w.alan.post(`/api/requisitions/${samsId}/order`).send({ expectedDeliveryDate: dayOffset(1) });
    travel(4);

    expect((await list(w.rita)).items.map((i: { requisitionId: string }) => i.requisitionId)).toEqual([ritas]);
    expect((await list(w.sam)).items.map((i: { requisitionId: string }) => i.requisitionId)).toEqual([samsId]);
    expect((await list(w.alan)).items).toHaveLength(2);
    expect((await list(w.bea)).items).toHaveLength(2);
    expect((await list(w.rita)).summary.active).toBe(1);
  });

  it('a requester sees an alert as DISMISSED once an approver dismissed it, with who and when', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    travel(3);
    await w.alan.post(`${ALERTS}/${id}/dismiss`).send({ comment: 'Vendor confirmed by phone' });
    const [alert] = (await list(w.rita, '?status=all')).items;
    expect(alert.status).toBe('DISMISSED');
    expect(alert.dismissal).toMatchObject({ dismissedBy: { id: w.ids.alan, name: 'Alan Approver', role: 'APPROVER' }, comment: 'Vendor confirmed by phone' });
    expect(Number.isNaN(Date.parse(alert.dismissal.dismissedAt))).toBe(false);
  });
});

describe('request validation and authentication', () => {
  it('401 without a session', async () => {
    const res = await rawRequest(createApp()).get(ALERTS);
    expect(res.status).toBe(401);
  });

  it.each([['status=bogus'], ['page=0'], ['page=abc'], ['pageSize=0'], ['pageSize=101'], ['pageSize=1.5']])('400 VALIDATION_ERROR for ?%s', async (query) => {
    const res = await w.alan.get(`${ALERTS}?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('responses are never cached', async () => {
    const res = await w.alan.get(ALERTS);
    expect(res.headers['cache-control']).toMatch(/no-store/);
  });
});
