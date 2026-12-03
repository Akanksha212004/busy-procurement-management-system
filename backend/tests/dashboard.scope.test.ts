import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { Prisma } from '../src/generated/prisma/client';
import { prisma } from '../src/lib/prisma';
import { visibleTo } from '../src/services/requisition.service';
import { visibleSql } from '../src/services/scope';
import { findSafeUserById } from '../src/services/user.service';
import { createDraft } from './helpers/requisition';
import { rawRequest } from './helpers/http';
import { buildWorld, createApprovedReq, createAssigned, createSubmitted, type World } from './helpers/module5';

let w: World;

beforeEach(async () => {
  w = await buildWorld();
});

const NEW_ENDPOINTS = [
  '/api/dashboard/requester',
  '/api/dashboard/approver',
  '/api/analytics/trends',
  '/api/analytics/status-distribution',
  '/api/analytics/spend',
  '/api/analytics/overdue-commitments',
  '/api/commitments/open/export',
];

describe('Module 5 authentication and role rules', () => {
  it.each(NEW_ENDPOINTS)('%s requires a session (401)', async (url) => {
    const res = await rawRequest(createApp()).get(url);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('the requester dashboard is REQUESTER-only and the approver dashboard APPROVER-only (403 FORBIDDEN)', async () => {
    for (const [client, url] of [
      [w.alan, '/api/dashboard/requester'],
      [w.bea, '/api/dashboard/requester'],
      [w.rita, '/api/dashboard/approver'],
      [w.sam, '/api/dashboard/approver'],
    ] as const) {
      const res = await client.get(url);
      expect(res.status, url).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    expect((await w.rita.get('/api/dashboard/requester')).status).toBe(200);
    expect((await w.alan.get('/api/dashboard/approver')).status).toBe(200);
  });

  it.each(NEW_ENDPOINTS.filter((u) => u !== '/api/dashboard/approver' && u !== '/api/dashboard/requester'))(
    '%s is reachable by both roles and never cacheable',
    async (url) => {
      for (const client of [w.rita, w.alan]) {
        const res = await client.get(url);
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
      }
    },
  );

  it('uses the standard { data, meta } envelope and the standard error shape', async () => {
    const ok = await w.rita.get('/api/analytics/status-distribution');
    expect(ok.body).toHaveProperty('data');
    expect(ok.body.meta).toMatchObject({ timestamp: expect.any(String) });
    const bad = await w.rita.get('/api/analytics/trends?weeks=0');
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: 'VALIDATION_ERROR', status: 400, details: { weeks: expect.any(Array) } });
  });

  it('only exposes GET (the new routes cannot mutate anything)', async () => {
    for (const url of NEW_ENDPOINTS) {
      const res = await w.rita.post(url).send({});
      expect([404, 405], url).toContain(res.status);
    }
  });
});

describe('SQL visibility predicate is identical to visibleTo()', () => {
  it('returns exactly the same requisition ids for requesters and approvers, drafts included', async () => {
    await createDraft(w.rita); // rita draft
    await createDraft(w.sam); // sam draft
    await createSubmitted(w.rita);
    await createSubmitted(w.sam);
    await createAssigned(w.sam, 'alan@example.com');
    await createApprovedReq(w.rita, w.bea, 'bea@example.com');

    for (const id of [w.ids.rita, w.ids.sam, w.ids.alan, w.ids.bea]) {
      const user = await findSafeUserById(id);
      expect(user).not.toBeNull();
      const viaPrisma = (await prisma.requisition.findMany({ where: visibleTo(user!), select: { id: true } })).map((r) => r.id).sort();
      const viaSql = (
        await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT r."id" FROM "requisitions" r WHERE ${visibleSql(user!)}`)
      )
        .map((r) => r.id)
        .sort();
      expect(viaSql, `user ${user!.email}`).toEqual(viaPrisma);
    }
  });

  it("approvers never see other requesters' drafts through any new endpoint", async () => {
    await createDraft(w.rita, { title: 'Secret draft', vendorName: 'DraftVendor' });
    const dist = await w.alan.get('/api/analytics/status-distribution?archived=all');
    expect(dist.body.data.total).toBe(0);
    const trends = await w.alan.get('/api/analytics/trends?weeks=2');
    expect(trends.body.data.totals.created).toBe(0);
  });
});
