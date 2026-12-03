import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createApp } from '../src/app';
import { rawRequest } from './helpers/http';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { createDraft, signIn, type Client } from './helpers/requisition';

let rita: Client;
let sam: Client;
let alan: Client;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeRequester('sam@example.com');
  await makeApprover('alan@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  sam = await signIn('sam@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
});

describe('GET /api/requisitions/:id', () => {
  it('returns the owner their requisition with line items', async () => {
    const draft = await createDraft(rita);
    const res = await rita.get(`/api/requisitions/${draft.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: draft.id, status: 'DRAFT', totalAmount: 4348.47 });
    expect(res.body.data.lineItems).toHaveLength(2);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it("hides another requester's requisition (404, not 403 — ids cannot be probed)", async () => {
    const draft = await createDraft(rita);
    const res = await sam.get(`/api/requisitions/${draft.id}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('REQUISITION_NOT_FOUND');
  });

  it("hides a requester's DRAFT from approvers but shows it once submitted", async () => {
    const draft = await createDraft(rita);
    expect((await alan.get(`/api/requisitions/${draft.id}`)).status).toBe(404);
    await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    const res = await alan.get(`/api/requisitions/${draft.id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('SUBMITTED');
  });

  it('returns 404 for an unknown id and 400 for a malformed id', async () => {
    expect((await rita.get('/api/requisitions/11111111-1111-4111-8111-111111111111')).status).toBe(404);
    const bad = await rita.get('/api/requisitions/not-a-uuid');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('VALIDATION_ERROR');
  });

  it('requires authentication', async () => {
    expect((await rawRequest(createApp()).get('/api/requisitions/11111111-1111-4111-8111-111111111111')).status).toBe(401);
    expect((await rawRequest(createApp()).get('/api/requisitions')).status).toBe(401);
  });
});

describe('GET /api/requisitions', () => {
  it('lists only my requisitions, without line items but with a count', async () => {
    await createDraft(rita);
    await createDraft(rita, { title: 'Second one' });
    await createDraft(sam, { title: 'Sam only' });
    const res = await rita.get('/api/requisitions');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
    expect(res.body.data.items).toHaveLength(2);
    expect(res.body.data.items[0].lineItems).toBeUndefined();
    expect(res.body.data.items[0].lineItemCount).toBe(2);
    expect(res.body.data.items.map((i: { title: string }) => i.title)).not.toContain('Sam only');
  });

  it("shows an approver other people's submitted requisitions but never their drafts", async () => {
    const submitted = await createDraft(rita, { title: 'Submitted one' });
    await createDraft(rita, { title: 'Still a draft' });
    await rita.post(`/api/requisitions/${submitted.id}/submit`).send();
    // Approvers can no longer create requisitions through the API (403), so seed the approver's
    // own row directly to keep covering the rule that a user always sees their own rows.
    const alanRow = await prisma.user.findUniqueOrThrow({ where: { email: 'alan@example.com' } });
    const mine = await prisma.requisition.create({ data: { title: 'Alan own draft', requesterId: alanRow.id } });

    const res = await alan.get('/api/requisitions');
    const titles = res.body.data.items.map((i: { title: string }) => i.title).sort();
    expect(titles).toEqual(['Alan own draft', 'Submitted one']);
    expect(mine.status).toBe('DRAFT');

    const onlyMine = await alan.get('/api/requisitions?mine=true');
    expect(onlyMine.body.data.items.map((i: { title: string }) => i.title)).toEqual(['Alan own draft']);
  });

  it('paginates with stable ordering', async () => {
    for (let i = 1; i <= 5; i++) await createDraft(rita, { title: `Requisition ${i}` });
    const p1 = await rita.get('/api/requisitions?pageSize=2&page=1&sortBy=requisitionNumber&sortOrder=asc');
    const p3 = await rita.get('/api/requisitions?pageSize=2&page=3&sortBy=requisitionNumber&sortOrder=asc');
    expect(p1.body.data).toMatchObject({ total: 5, totalPages: 3, pageSize: 2 });
    expect(p1.body.data.items.map((i: { title: string }) => i.title)).toEqual(['Requisition 1', 'Requisition 2']);
    expect(p3.body.data.items.map((i: { title: string }) => i.title)).toEqual(['Requisition 5']);
  });

  it('filters by status, searches title and number, and sorts by total', async () => {
    const a = await createDraft(rita, { title: 'Office chairs', lineItems: [{ itemName: 'Chair', quantity: 10, unitPrice: 100 }] });
    await createDraft(rita, { title: 'Monitors', lineItems: [{ itemName: 'Monitor', quantity: 2, unitPrice: 300 }] });
    await rita.post(`/api/requisitions/${a.id}/submit`).send();

    const pending = await rita.get('/api/requisitions?status=SUBMITTED');
    expect(pending.body.data.items.map((i: { title: string }) => i.title)).toEqual(['Office chairs']);

    expect((await rita.get('/api/requisitions?q=MONITOR')).body.data.total).toBe(1);
    expect((await rita.get('/api/requisitions?q=REQ-000002')).body.data.items[0].title).toBe('Monitors');

    const asc = await rita.get('/api/requisitions?sortBy=totalAmount&sortOrder=asc');
    expect(asc.body.data.items.map((i: { totalAmount: number }) => i.totalAmount)).toEqual([600, 1000]);
  });

  it('rejects invalid query parameters (400)', async () => {
    for (const qs of ['pageSize=1000', 'page=0', 'status=PENDING_APPROVAL', 'status=BOGUS', 'archived=maybe', 'sortBy=password', 'mine=yes', 'assignedToMe=yes']) {
      const res = await rita.get(`/api/requisitions?${qs}`);
      expect(res.status, qs).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
  });
});
