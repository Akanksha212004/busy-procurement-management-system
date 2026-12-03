import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createDraft } from './helpers/requisition';
import {
  buildWorld,
  createApprovedReq,
  createAssigned,
  createSubmitted,
  dayOffset,
  firstLineId,
  orderedSingleLine,
  receiveQty,
  setExpectedDelivery,
  type World,
} from './helpers/module5';

let w: World;

beforeEach(async () => {
  w = await buildWorld();
});

/**
 * Rita: 1 draft, 1 submitted, 1 approved, 1 rejected, 1 ordered (4 of 10 received, 100.00), 1 received (10.00)
 * and 1 archived draft. Sam has unrelated data that must never leak into Rita's numbers.
 */
async function seedRita() {
  await createDraft(w.rita, { title: 'Rita draft' });
  await createSubmitted(w.rita, { title: 'Rita submitted' });
  await createApprovedReq(w.rita, w.alan, 'alan@example.com', { title: 'Rita approved' });
  const rejected = await createAssigned(w.rita, 'alan@example.com', { title: 'Rita rejected' });
  const rej = await w.alan.post(`/api/requisitions/${rejected.id}/reject`).send({ reason: 'Over budget this quarter' });
  expect(rej.status).toBe(200);

  const ordered = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Rita ordered', qty: 10, price: '10.00' });
  await receiveQty(w.rita, ordered, await firstLineId(w.rita, ordered), 4);
  const received = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Rita received', qty: 2, price: '5.00' });
  await receiveQty(w.rita, received, await firstLineId(w.rita, received), 2);

  const archived = await createDraft(w.rita, { title: 'Rita archived' });
  expect((await w.rita.post(`/api/requisitions/${archived.id}/archive`).send()).status).toBe(200);
  return { ordered, received };
}

async function seedSam() {
  await createSubmitted(w.sam, { title: 'Sam submitted' });
  const o = await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { title: 'Sam ordered', qty: 5, price: '1000.00', expected: dayOffset(-10) });
  return o;
}

describe('GET /api/dashboard/requester', () => {
  it('returns zeroed, complete statistics for a brand-new requester', async () => {
    const res = await w.rita.get('/api/dashboard/requester');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.role).toBe('REQUESTER');
    expect(d.totals).toEqual({ requisitions: 0, archived: 0 });
    expect(Object.keys(d.byStatus).sort()).toEqual(['APPROVED', 'DRAFT', 'ORDERED', 'RECEIVED', 'REJECTED', 'SUBMITTED']);
    for (const s of Object.values(d.byStatus)) expect(s).toEqual({ count: 0, amount: 0 });
    expect(d.commitments).toEqual({
      open: { requisitions: 0, lines: 0, outstandingValue: 0 },
      overdue: { requisitions: 0, lines: 0, outstandingValue: 0 },
      dueWithin7Days: 0,
    });
    expect(d.recent).toEqual([]);
    expect(d.recentRejections).toEqual([]);
    expect(() => new Date(d.generatedAt).toISOString()).not.toThrow();
  });

  it("reports the requester's real counts and exact amounts per status", async () => {
    await seedRita();
    await seedSam();
    const d = (await w.rita.get('/api/dashboard/requester')).body.data;

    expect(d.totals).toEqual({ requisitions: 6, archived: 1 });
    expect(d.byStatus.DRAFT.count).toBe(1);
    expect(d.byStatus.SUBMITTED).toEqual({ count: 1, amount: 4348.47 });
    expect(d.byStatus.APPROVED).toEqual({ count: 1, amount: 4348.47 });
    expect(d.byStatus.REJECTED).toEqual({ count: 1, amount: 4348.47 });
    expect(d.byStatus.ORDERED).toEqual({ count: 1, amount: 100 });
    expect(d.byStatus.RECEIVED).toEqual({ count: 1, amount: 10 });
    const sum = Object.values(d.byStatus as Record<string, { count: number }>).reduce((a, s) => a + s.count, 0);
    expect(sum).toBe(d.totals.requisitions);
  });

  it('computes open commitments, overdue and due-soon from real order and receiving data', async () => {
    const { ordered } = await seedRita();
    await setExpectedDelivery(ordered, dayOffset(3));
    let d = (await w.rita.get('/api/dashboard/requester')).body.data;
    // 10 boxes at 10.00, 4 received: 6 outstanding = 60.00. The fully received requisition is not a commitment.
    expect(d.commitments.open).toEqual({ requisitions: 1, lines: 1, outstandingValue: 60 });
    expect(d.commitments.overdue.requisitions).toBe(0);
    expect(d.commitments.dueWithin7Days).toBe(1);

    await setExpectedDelivery(ordered, dayOffset(-4));
    d = (await w.rita.get('/api/dashboard/requester')).body.data;
    expect(d.commitments.overdue).toEqual({ requisitions: 1, lines: 1, outstandingValue: 60 });
    expect(d.commitments.dueWithin7Days).toBe(0);

    // Today is not overdue (strictly before today), and counts as due soon.
    await setExpectedDelivery(ordered, dayOffset(0));
    d = (await w.rita.get('/api/dashboard/requester')).body.data;
    expect(d.commitments.overdue.requisitions).toBe(0);
    expect(d.commitments.dueWithin7Days).toBe(1);
  });

  it("never includes another requester's data (Sam's overdue order stays out of Rita's dashboard)", async () => {
    await seedRita();
    await seedSam();
    const rita = (await w.rita.get('/api/dashboard/requester')).body.data;
    expect(rita.commitments.overdue.requisitions).toBe(0);
    const ritaJson = JSON.stringify(rita);
    expect(ritaJson).not.toContain(w.ids.sam);
    expect(ritaJson).not.toContain('Sam submitted');
    expect(ritaJson).not.toContain('Sam ordered');
    const sam = (await w.sam.get('/api/dashboard/requester')).body.data;
    expect(sam.totals.requisitions).toBe(2);
    expect(sam.commitments.overdue).toEqual({ requisitions: 1, lines: 1, outstandingValue: 5000 });
    const samJson = JSON.stringify(sam);
    expect(samJson).not.toContain(w.ids.rita);
    expect(samJson).not.toContain('Rita draft');
    expect(samJson).not.toContain('Rita ordered');
  });

  it('lists the five most recently changed requisitions, newest first, excluding archived', async () => {
    await seedRita();
    const d = (await w.rita.get('/api/dashboard/requester')).body.data;
    expect(d.recent).toHaveLength(5);
    const times = d.recent.map((r: { updatedAt: string }) => Date.parse(r.updatedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(d.recent.map((r: { title: string }) => r.title)).not.toContain('Rita archived');
    expect(d.recent[0]).toMatchObject({ requisitionNumber: expect.stringMatching(/^REQ-\d{6}$/), requester: { id: w.ids.rita } });
  });

  it('shows my latest rejection with the approver reason', async () => {
    await seedRita();
    const d = (await w.rita.get('/api/dashboard/requester')).body.data;
    expect(d.recentRejections).toHaveLength(1);
    expect(d.recentRejections[0]).toMatchObject({ title: 'Rita rejected', reason: 'Over budget this quarter' });
    expect(d.recentRejections[0].decidedAt).toEqual(expect.any(String));
  });

  it('reflects changes immediately (live queries, no stale cache)', async () => {
    expect((await w.rita.get('/api/dashboard/requester')).body.data.totals.requisitions).toBe(0);
    await createDraft(w.rita);
    expect((await w.rita.get('/api/dashboard/requester')).body.data.totals.requisitions).toBe(1);
    const row = await prisma.requisition.findFirstOrThrow({ where: { requesterId: w.ids.rita } });
    await prisma.requisition.update({ where: { id: row.id }, data: { archivedAt: new Date() } });
    const d = (await w.rita.get('/api/dashboard/requester')).body.data;
    expect(d.totals).toEqual({ requisitions: 0, archived: 1 });
  });
});
