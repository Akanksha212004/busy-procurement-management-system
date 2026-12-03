import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { getTrends, weekStartUtc, weekWindow } from '../src/services/analytics.service';
import { findSafeUserById } from '../src/services/user.service';
import { createDraft } from './helpers/requisition';
import { DAY_MS, buildWorld, createAssigned, createSubmitted, type World } from './helpers/module5';

let w: World;

beforeEach(async () => {
  w = await buildWorld();
});

describe('week helpers (pure)', () => {
  it('weeks start on Monday 00:00 UTC', () => {
    expect(weekStartUtc(new Date('2026-12-03T10:00:00Z'))).toBe('2026-11-30'); // Thursday
    expect(weekStartUtc(new Date('2026-11-30T00:00:00Z'))).toBe('2026-11-30'); // Monday 00:00 itself
    expect(weekStartUtc(new Date('2026-11-29T23:59:59.999Z'))).toBe('2026-11-23'); // Sunday night = previous week
    expect(weekStartUtc(new Date('2026-12-06T23:59:59Z'))).toBe('2026-11-30'); // Sunday
  });

  it('builds a continuous oldest-first window that ends with the current week', () => {
    const window = weekWindow(new Date('2026-12-03T10:00:00Z'), 4);
    expect(window).toEqual(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    // A window that crosses the new year.
    expect(weekWindow(new Date('2027-01-05T00:00:00Z'), 3)).toEqual(['2026-12-21', '2026-12-28', '2027-01-04']);
    expect(weekWindow(new Date('2026-12-03T10:00:00Z'), 1)).toEqual(['2026-11-30']);
  });
});

describe('GET /api/analytics/trends', () => {
  it('returns a zero-filled series of the requested length (default 12 weeks) even with no data', async () => {
    const res = await w.rita.get('/api/analytics/trends');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.weeks).toBe(12);
    expect(d.timezone).toBe('UTC');
    expect(d.points).toHaveLength(12);
    for (const p of d.points) {
      expect(p).toMatchObject({ created: 0, submitted: 0, submittedAmount: 0, approved: 0, rejected: 0 });
      expect(new Date(`${p.weekStart}T00:00:00Z`).getUTCDay()).toBe(1); // Monday
      expect(new Date(`${p.weekEnd}T00:00:00Z`).getUTCDay()).toBe(0); // Sunday
    }
    const starts = d.points.map((p: { weekStart: string }) => p.weekStart);
    expect([...starts].sort()).toEqual(starts);
    expect(d.points[11].weekStart).toBe(weekStartUtc(new Date()));
  });

  it('counts this week\'s creations, submissions (with value) and approval decisions', async () => {
    await createDraft(w.rita); // created only
    await createSubmitted(w.rita); // created + submitted
    const a = await createAssigned(w.rita, 'alan@example.com');
    const r = await createAssigned(w.sam, 'alan@example.com');
    await w.alan.post(`/api/requisitions/${a.id}/approve`).send({});
    await w.alan.post(`/api/requisitions/${r.id}/reject`).send({ reason: 'Not needed' });

    const d = (await w.rita.get('/api/analytics/trends?weeks=4')).body.data;
    const current = d.points[3];
    // Rita sees only her own: 3 created, 2 submitted (4348.47 each: `submitted` + the assigned one), 1 approved;
    // Sam's rejection is not hers.
    expect(current).toMatchObject({ created: 3, submitted: 2, submittedAmount: 8696.94, approved: 1, rejected: 0 });
    expect(d.points.slice(0, 3).every((p: { created: number }) => p.created === 0)).toBe(true);
    expect(d.totals).toEqual({ created: 3, submitted: 2, submittedAmount: 8696.94, approved: 1, rejected: 0 });

    // The approver sees everything non-draft: Rita's draft is excluded, so only 3 requisitions are visible
    // (Rita's two submitted ones + Sam's), and he sees both decisions.
    const alan = (await w.alan.get('/api/analytics/trends?weeks=4')).body.data;
    expect(alan.points[3]).toMatchObject({ created: 3, submitted: 3, approved: 1, rejected: 1 });
  });

  it('places activity in the right past week (backdated timestamps; Monday boundary respected)', async () => {
    const a = await createSubmitted(w.rita);
    const b = await createSubmitted(w.rita);
    const c = await createSubmitted(w.rita);
    const now = new Date();
    const thisMonday = Date.parse(`${weekStartUtc(now)}T00:00:00.000Z`);
    // a: last Sunday 23:59:59.999 (previous week) | b: this Monday 00:00:00.000 (this week) | c: 3 weeks ago
    await prisma.requisition.update({ where: { id: a.id }, data: { createdAt: new Date(thisMonday - 1), submittedAt: new Date(thisMonday - 1) } });
    await prisma.requisition.update({ where: { id: b.id }, data: { createdAt: new Date(thisMonday), submittedAt: new Date(thisMonday) } });
    await prisma.requisition.update({ where: { id: c.id }, data: { createdAt: new Date(thisMonday - 21 * DAY_MS + 5000), submittedAt: new Date(thisMonday - 21 * DAY_MS + 5000) } });

    const { points } = (await w.rita.get('/api/analytics/trends?weeks=5')).body.data;
    const by = Object.fromEntries(points.map((p: { weekStart: string }, i: number) => [i, p]));
    expect(by[4].created).toBe(1); // b (Monday 00:00 belongs to the NEW week)
    expect(by[3].created).toBe(1); // a (Sunday 23:59:59.999 belongs to the OLD week)
    expect(by[1].created).toBe(1); // c: 3 weeks back
    expect(by[0].created + by[2].created).toBe(0);
    expect(by[3].submitted).toBe(1);
    expect(by[3].submittedAmount).toBe(4348.47);
  });

  it('excludes activity older than the window', async () => {
    const old = await createSubmitted(w.rita);
    await prisma.requisition.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 200 * DAY_MS), submittedAt: new Date(Date.now() - 200 * DAY_MS) } });
    // 200 days is ~28.6 weeks: outside a 12-week window, inside a 52-week one.
    expect((await w.rita.get('/api/analytics/trends?weeks=12')).body.data.totals.created).toBe(0);
    const wide = (await w.rita.get('/api/analytics/trends?weeks=52')).body.data;
    expect(wide.totals.created).toBe(1);
    expect(wide.points[wide.points.length - 1].created).toBe(0);
  });

  it('buckets audit-trail decisions by week using a fixed clock (service level)', async () => {
    const a = await createAssigned(w.rita, 'alan@example.com');
    await w.alan.post(`/api/requisitions/${a.id}/approve`).send({});
    const rita = (await findSafeUserById(w.ids.rita))!;
    // Pretend "now" is two weeks later: this week's events must appear two buckets before the last one.
    const result = await getTrends(rita, { weeks: 4 }, new Date(Date.now() + 14 * DAY_MS));
    expect(result.points.map((p) => p.approved)).toEqual([0, 1, 0, 0]);
    expect(result.points.map((p) => p.created)).toEqual([0, 1, 0, 0]);
    // And with a clock three weeks later the event falls out of a 3-week window entirely.
    const out = await getTrends(rita, { weeks: 3 }, new Date(Date.now() + 21 * DAY_MS));
    expect(out.totals).toMatchObject({ created: 0, approved: 0 });
  });

  it('does not leak data between requesters', async () => {
    await createSubmitted(w.sam);
    expect((await w.rita.get('/api/analytics/trends?weeks=4')).body.data.totals.created).toBe(0);
    expect((await w.sam.get('/api/analytics/trends?weeks=4')).body.data.totals.created).toBe(1);
  });

  it.each(['weeks=0', 'weeks=53', 'weeks=-1', 'weeks=abc', 'weeks=2.5'])('rejects invalid %s with 400', async (qs) => {
    const res = await w.rita.get(`/api/analytics/trends?${qs}`);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details.weeks).toBeDefined();
  });
});
