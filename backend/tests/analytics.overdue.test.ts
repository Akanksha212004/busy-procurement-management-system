import { beforeEach, describe, expect, it } from 'vitest';
import { listOverdueCommitments } from '../src/services/commitment.service';
import { findSafeUserById } from '../src/services/user.service';
import { buildWorld, dayOffset, firstLineId, orderedSingleLine, receiveQty, setExpectedDelivery, type World } from './helpers/module5';

let w: World;

beforeEach(async () => {
  w = await buildWorld();
});

async function seedOverdue() {
  const five = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Five days late', qty: 10, price: '10.00', vendorName: 'Acme', expected: dayOffset(-5) });
  const two = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Two days late', qty: 4, price: '25.00', vendorName: 'Globex', expected: dayOffset(-2) });
  const future = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'On time', expected: dayOffset(3) });
  const none = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'No date', expected: null });
  const today = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Due today', expected: dayOffset(0) });
  const done = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Late but received', qty: 2, price: '5.00', expected: dayOffset(-9) });
  await receiveQty(w.rita, done, await firstLineId(w.rita, done), 2);
  await receiveQty(w.rita, five, await firstLineId(w.rita, five), 3); // 7 left = 70.00
  return { five, two, future, none, today, done };
}

describe('GET /api/analytics/overdue-commitments', () => {
  it('is empty when nothing is overdue', async () => {
    const d = (await w.rita.get('/api/analytics/overdue-commitments')).body.data;
    expect(d.items).toEqual([]);
    expect(d.total).toBe(0);
    expect(d.totalPages).toBe(1);
    expect(d.summary).toEqual({ requisitions: 0, lines: 0, outstandingValue: 0 });
  });

  it('lists only ORDERED requisitions past their expected date, most overdue first', async () => {
    await seedOverdue();
    const d = (await w.rita.get('/api/analytics/overdue-commitments')).body.data;
    expect(d.items.map((i: { title: string }) => i.title)).toEqual(['Five days late', 'Two days late']);
    expect(d.asOf).toBe(dayOffset(0));
    expect(d.items[0]).toMatchObject({
      daysOverdue: 5,
      expectedDeliveryDate: dayOffset(-5),
      vendorName: 'Acme',
      openLines: 1,
      totalAmount: 100,
      outstandingValue: 70,
      purchaseOrderNumber: 'PO-1001',
      requisitionNumber: expect.stringMatching(/^REQ-\d{6}$/),
      requester: { id: w.ids.rita },
    });
    expect(d.items[1]).toMatchObject({ daysOverdue: 2, outstandingValue: 100, totalAmount: 100 });
    // Never listed: on time, no date, due today (not yet late), fully received.
    const titles = d.items.map((i: { title: string }) => i.title);
    for (const t of ['On time', 'No date', 'Due today', 'Late but received']) expect(titles).not.toContain(t);
  });

  it('summary covers every overdue commitment and matches the list (SQL and JS agree to the cent)', async () => {
    await seedOverdue();
    const d = (await w.rita.get('/api/analytics/overdue-commitments?pageSize=1')).body.data;
    expect(d.summary).toEqual({ requisitions: 2, lines: 2, outstandingValue: 170 });
    const all = (await w.rita.get('/api/analytics/overdue-commitments')).body.data;
    const listed = all.items.reduce((acc: number, i: { outstandingValue: number }) => acc + Math.round(i.outstandingValue * 100), 0);
    expect(listed).toBe(Math.round(all.summary.outstandingValue * 100));
  });

  it('agrees between SQL and JS on half-up rounding of fractional receipts', async () => {
    // 1.500 x 0.15 = 0.225 -> 0.23; received 0.500 -> 0.08; outstanding 0.15
    const id = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: '1.500', price: '0.15', expected: dayOffset(-1) });
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), '0.500');
    const d = (await w.rita.get('/api/analytics/overdue-commitments')).body.data;
    expect(d.items[0].outstandingValue).toBe(0.15);
    expect(d.summary.outstandingValue).toBe(0.15);
  });

  it('paginates server-side with stable, non-overlapping pages', async () => {
    for (let i = 1; i <= 5; i++) {
      await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: `Late ${i}`, expected: dayOffset(-i) });
    }
    const p1 = (await w.rita.get('/api/analytics/overdue-commitments?pageSize=2&page=1')).body.data;
    const p2 = (await w.rita.get('/api/analytics/overdue-commitments?pageSize=2&page=2')).body.data;
    const p3 = (await w.rita.get('/api/analytics/overdue-commitments?pageSize=2&page=3')).body.data;
    const p4 = (await w.rita.get('/api/analytics/overdue-commitments?pageSize=2&page=4')).body.data;
    expect([p1.total, p1.totalPages, p1.page, p1.pageSize]).toEqual([5, 3, 1, 2]);
    expect(p1.items.map((i: { title: string }) => i.title)).toEqual(['Late 5', 'Late 4']);
    expect(p2.items.map((i: { title: string }) => i.title)).toEqual(['Late 3', 'Late 2']);
    expect(p3.items.map((i: { title: string }) => i.title)).toEqual(['Late 1']);
    expect(p4.items).toEqual([]);
    // Summary is page-independent.
    expect(p1.summary).toEqual(p3.summary);
  });

  it('is scoped: requesters see only their own, approvers see everyone\'s', async () => {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Rita late', expected: dayOffset(-3) });
    await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { title: 'Sam late', expected: dayOffset(-4) });
    const rita = (await w.rita.get('/api/analytics/overdue-commitments')).body.data;
    expect(rita.items.map((i: { title: string }) => i.title)).toEqual(['Rita late']);
    expect(rita.summary.requisitions).toBe(1);
    const sam = (await w.sam.get('/api/analytics/overdue-commitments')).body.data;
    expect(sam.items.map((i: { title: string }) => i.title)).toEqual(['Sam late']);
    for (const approver of [w.alan, w.bea]) {
      const d = (await approver.get('/api/analytics/overdue-commitments')).body.data;
      expect(d.items.map((i: { title: string }) => i.title)).toEqual(['Sam late', 'Rita late']);
      expect(d.summary.requisitions).toBe(2);
    }
  });

  it('uses the supplied date as "today" (service level, fixed clock)', async () => {
    const id = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { expected: dayOffset(10) });
    const rita = (await findSafeUserById(w.ids.rita))!;
    expect((await listOverdueCommitments(rita, { page: 1, pageSize: 20 }, dayOffset(0))).total).toBe(0);
    const later = await listOverdueCommitments(rita, { page: 1, pageSize: 20 }, dayOffset(14));
    expect(later.total).toBe(1);
    expect(later.items[0]).toMatchObject({ id, daysOverdue: 4 });
    expect(later.asOf).toBe(dayOffset(14));
    await setExpectedDelivery(id, null);
    expect((await listOverdueCommitments(rita, { page: 1, pageSize: 20 }, dayOffset(14))).total).toBe(0);
  });

  it.each(['page=0', 'pageSize=0', 'pageSize=101', 'page=abc'])('rejects invalid %s with 400', async (qs) => {
    expect((await w.rita.get(`/api/analytics/overdue-commitments?${qs}`)).status).toBe(400);
  });
});
