import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createDraft } from './helpers/requisition';
import {
  DAY_MS,
  buildWorld,
  createApprovedReq,
  createAssigned,
  createSubmitted,
  firstLineId,
  orderedSingleLine,
  receiveQty,
  type World,
} from './helpers/module5';

let w: World;

beforeEach(async () => {
  w = await buildWorld();
});

describe('GET /api/analytics/status-distribution', () => {
  it('always returns all six statuses in lifecycle order, zero-filled', async () => {
    const d = (await w.rita.get('/api/analytics/status-distribution')).body.data;
    expect(d.items.map((i: { status: string }) => i.status)).toEqual(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED']);
    expect(d.total).toBe(0);
    expect(d.totalAmount).toBe(0);
    expect(d.items.every((i: { count: number; percentage: number }) => i.count === 0 && i.percentage === 0)).toBe(true);
    expect(d.archived).toBe('active');
  });

  it('returns exact counts, amounts and percentages from the database', async () => {
    await createDraft(w.rita);
    await createSubmitted(w.rita);
    await createApprovedReq(w.rita, w.alan, 'alan@example.com');
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: 10, price: '10.00' });

    const d = (await w.rita.get('/api/analytics/status-distribution')).body.data;
    const get = (s: string) => d.items.find((i: { status: string }) => i.status === s);
    expect(d.total).toBe(4);
    expect(get('DRAFT')).toMatchObject({ count: 1, totalAmount: 4348.47, percentage: 25 });
    expect(get('SUBMITTED')).toMatchObject({ count: 1, percentage: 25 });
    expect(get('APPROVED')).toMatchObject({ count: 1, percentage: 25 });
    expect(get('ORDERED')).toMatchObject({ count: 1, totalAmount: 100, percentage: 25 });
    expect(get('REJECTED').count).toBe(0);
    expect(d.totalAmount).toBe(3 * 4348.47 + 100);
  });

  it('rounds percentages to one decimal and they add up to ~100', async () => {
    for (let i = 0; i < 3; i++) await createDraft(w.rita);
    const d = (await w.rita.get('/api/analytics/status-distribution')).body.data;
    expect(d.items[0].percentage).toBe(100);
    await createSubmitted(w.rita);
    await createSubmitted(w.rita);
    await createSubmitted(w.rita);
    const e = (await w.rita.get('/api/analytics/status-distribution')).body.data;
    expect(e.items.map((i: { percentage: number }) => i.percentage).slice(0, 2)).toEqual([50, 50]);
  });

  it('supports archived=active|archived|all', async () => {
    await createDraft(w.rita);
    const archived = await createDraft(w.rita);
    await w.rita.post(`/api/requisitions/${archived.id}/archive`).send();
    const total = async (q: string) => (await w.rita.get(`/api/analytics/status-distribution${q}`)).body.data.total;
    expect(await total('')).toBe(1);
    expect(await total('?archived=active')).toBe(1);
    expect(await total('?archived=archived')).toBe(1);
    expect(await total('?archived=all')).toBe(2);
    const bad = await w.rita.get('/api/analytics/status-distribution?archived=maybe');
    expect(bad.status).toBe(400);
  });

  it('is scoped: requesters see only their own, approvers all non-draft', async () => {
    await createDraft(w.rita);
    await createSubmitted(w.rita);
    await createSubmitted(w.sam);
    expect((await w.rita.get('/api/analytics/status-distribution')).body.data.total).toBe(2);
    expect((await w.sam.get('/api/analytics/status-distribution')).body.data.total).toBe(1);
    const alan = (await w.alan.get('/api/analytics/status-distribution')).body.data;
    expect(alan.total).toBe(2); // two submitted, Rita's draft hidden
    expect(alan.items.find((i: { status: string }) => i.status === 'DRAFT').count).toBe(0);
  });
});

describe('GET /api/analytics/spend', () => {
  async function seedSpend() {
    // A: 10 x 10.00 = 100.00, 4 received (received 40.00, outstanding 60.00)  Acme / IT
    const a = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: 10, price: '10.00', vendorName: 'Acme', department: 'IT' });
    await receiveQty(w.rita, a, await firstLineId(w.rita, a), 4);
    // B: 3 x 33.33 = 99.99, 1 received (33.33 / 66.66)  Globex / Ops
    const b = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: 3, price: '33.33', vendorName: 'Globex', department: 'Ops' });
    await receiveQty(w.rita, b, await firstLineId(w.rita, b), 1);
    // C: 4 x 5.00 = 20.00 fully received -> RECEIVED  Acme / IT
    const c = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: 4, price: '5.00', vendorName: 'Acme', department: 'IT' });
    await receiveQty(w.rita, c, await firstLineId(w.rita, c), 4);
    // Not spend: draft, submitted, approved
    await createDraft(w.rita);
    await createSubmitted(w.rita);
    await createApprovedReq(w.rita, w.alan, 'alan@example.com');
    return { a, b, c };
  }

  it('returns zeros and a zero-filled weekly series when nothing was ordered', async () => {
    const d = (await w.rita.get('/api/analytics/spend?weeks=6')).body.data;
    expect(d.summary).toEqual({ orders: 0, committed: 0, received: 0, outstanding: 0 });
    expect(d.weekly).toHaveLength(6);
    expect(d.weekly.every((x: { orders: number; committed: number }) => x.orders === 0 && x.committed === 0)).toBe(true);
    expect(d.byDepartment).toEqual([]);
    expect(d.byVendor).toEqual([]);
  });

  it('counts only ORDERED and RECEIVED requisitions; received + outstanding = committed exactly', async () => {
    await seedSpend();
    const d = (await w.rita.get('/api/analytics/spend')).body.data;
    expect(d.summary.orders).toBe(3);
    expect(d.summary.committed).toBe(219.99);
    expect(d.summary.received).toBe(93.33); // 40.00 + 33.33 + 20.00
    expect(d.summary.outstanding).toBe(126.66); // 60.00 + 66.66
    expect(Math.round((d.summary.received + d.summary.outstanding) * 100)).toBe(Math.round(d.summary.committed * 100));
    expect(d.weekly[d.weekly.length - 1]).toMatchObject({ orders: 3, committed: 219.99 });
  });

  it('breaks spend down by department and vendor, largest first, honouring `top`', async () => {
    await seedSpend();
    const d = (await w.rita.get('/api/analytics/spend')).body.data;
    expect(d.byVendor).toEqual([
      { name: 'Acme', orders: 2, committed: 120 },
      { name: 'Globex', orders: 1, committed: 99.99 },
    ]);
    expect(d.byDepartment).toEqual([
      { name: 'IT', orders: 2, committed: 120 },
      { name: 'Ops', orders: 1, committed: 99.99 },
    ]);
    const top1 = (await w.rita.get('/api/analytics/spend?top=1')).body.data;
    expect(top1.byVendor).toHaveLength(1);
    expect(top1.byVendor[0].name).toBe('Acme');
    expect(top1.summary.committed).toBe(219.99); // totals still cover everything
  });

  it('labels blank vendor / department as "Unspecified"', async () => {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: 1, price: '50.00', vendorName: '', department: '' });
    const d = (await w.rita.get('/api/analytics/spend')).body.data;
    expect(d.byVendor).toEqual([{ name: 'Unspecified', orders: 1, committed: 50 }]);
    expect(d.byDepartment).toEqual([{ name: 'Unspecified', orders: 1, committed: 50 }]);
  });

  it('uses exact half-up rounding for received value (fractional quantities)', async () => {
    // 1.500 x 0.15 = 0.225 -> 0.23 line total. Receive 0.500 -> 0.075 -> 0.08 received, 0.15 outstanding.
    const id = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: '1.500', price: '0.15' });
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), '0.500');
    const d = (await w.rita.get('/api/analytics/spend')).body.data;
    expect(d.summary).toMatchObject({ committed: 0.23, received: 0.08, outstanding: 0.15 });
  });

  it('only includes orders inside the requested week window', async () => {
    const { a } = await seedSpend();
    await prisma.requisition.update({ where: { id: a }, data: { orderedAt: new Date(Date.now() - 100 * DAY_MS) } });
    const four = (await w.rita.get('/api/analytics/spend?weeks=4')).body.data;
    expect(four.summary.orders).toBe(2);
    expect(four.summary.committed).toBe(119.99);
    const fiftyTwo = (await w.rita.get('/api/analytics/spend?weeks=52')).body.data;
    expect(fiftyTwo.summary.orders).toBe(3);
    expect(fiftyTwo.summary.committed).toBe(219.99);
    // The old order shows up in an older weekly bucket, not the current one.
    const nonZero = fiftyTwo.weekly.filter((x: { orders: number }) => x.orders > 0);
    expect(nonZero).toHaveLength(2);
  });

  it('is scoped to what the caller may see', async () => {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: 10, price: '10.00', vendorName: 'Acme' });
    await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { qty: 5, price: '20.00', vendorName: 'Globex' });
    expect((await w.rita.get('/api/analytics/spend')).body.data.summary.committed).toBe(100);
    expect((await w.sam.get('/api/analytics/spend')).body.data.summary.committed).toBe(100);
    const alan = (await w.alan.get('/api/analytics/spend')).body.data;
    expect(alan.summary).toMatchObject({ orders: 2, committed: 200 });
    expect(alan.byVendor.map((v: { name: string }) => v.name).sort()).toEqual(['Acme', 'Globex']);
  });

  it.each(['weeks=0', 'weeks=53', 'top=0', 'top=26', 'top=x'])('rejects invalid %s with 400', async (qs) => {
    expect((await w.rita.get(`/api/analytics/spend?${qs}`)).status).toBe(400);
  });
});
