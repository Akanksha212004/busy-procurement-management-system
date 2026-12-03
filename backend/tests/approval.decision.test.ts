import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { auditEvents, createAssigned, createSubmitted, idOf, singleLine } from './helpers/approval';
import { rawRequest } from './helpers/http';
import { createDraft, signIn, type Client } from './helpers/requisition';

let rita: Client;
let sam: Client;
let alan: Client;
let bella: Client;

const approve = (c: Client, id: string, body: Record<string, unknown> = {}) => c.post(`/api/requisitions/${id}/approve`).send(body);
const reject = (c: Client, id: string, body: Record<string, unknown> = { reason: 'Over budget' }) => c.post(`/api/requisitions/${id}/reject`).send(body);
const stored = (id: string) => prisma.requisition.findUniqueOrThrow({ where: { id } });

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeRequester('sam@example.com');
  await makeApprover('alan@example.com');
  await makeApprover('bella@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  sam = await signIn('sam@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  bella = await signIn('bella@example.com', APPROVER_PASSWORD);
});

describe('POST /api/requisitions/:id/approve — success', () => {
  it('lets the assigned approver approve, stamping the decision and writing an audit event', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await approve(alan, req.id, { comment: '  Looks good  ' });
    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/approved/i);
    expect(res.body.data).toMatchObject({
      id: req.id,
      status: 'APPROVED',
      decisionComment: 'Looks good',
      decidedBy: { email: 'alan@example.com' },
      assignedApprover: { email: 'alan@example.com' },
      totalAmount: 4348.47,
      lineItemCount: 2,
    });
    expect(Date.parse(res.body.data.decidedAt)).not.toBeNaN();

    const events = await auditEvents(req.id);
    expect(events.map((e) => e.eventType)).toEqual(['APPROVER_ASSIGNED', 'APPROVED']);
    expect(events[1]).toMatchObject({
      actorId: await idOf('alan@example.com'),
      actorName: 'Alan Approver',
      actorRole: 'APPROVER',
      previousStatus: 'SUBMITTED',
      newStatus: 'APPROVED',
      comment: 'Looks good',
    });
    // decidedAt on the requisition and the event timestamp are the same instant.
    expect(events[1]!.createdAt.toISOString()).toBe(res.body.data.decidedAt);
  });

  it('works without a comment (null)', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await approve(alan, req.id);
    expect(res.status).toBe(200);
    expect(res.body.data.decisionComment).toBeNull();
    expect((await auditEvents(req.id)).at(-1)!.comment).toBeNull();
  });

  it('keeps every Module 2 response field (additive change only)', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await approve(alan, req.id);
    for (const key of ['id', 'requisitionNumber', 'title', 'description', 'department', 'vendorName', 'priority', 'status', 'neededBy', 'totalAmount', 'lineItemCount', 'requester', 'isArchived', 'archivedAt', 'submittedAt', 'createdAt', 'updatedAt', 'lineItems']) {
      expect(res.body.data).toHaveProperty(key);
    }
    expect(res.body.data.lineItems[0]).toHaveProperty('itemName');
  });

  it('allows approval when the total equals the approval limit exactly', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await prisma.user.update({ where: { email: 'alan@example.com' }, data: { approvalLimit: '4348.47' } });
    expect((await approve(alan, req.id)).status).toBe(200);
  });

  it('makes the final status visible to the requester and filterable', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await approve(alan, req.id);
    expect((await rita.get(`/api/requisitions/${req.id}`)).body.data.status).toBe('APPROVED');
    const list = await rita.get('/api/requisitions?status=APPROVED');
    expect(list.body.data.items.map((r: { id: string }) => r.id)).toEqual([req.id]);
    expect((await rita.get('/api/requisitions?status=SUBMITTED')).body.data.items).toHaveLength(0);
  });

  it('freezes the requisition: it can no longer be edited, submitted or archived (Module 2 rules)', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await approve(alan, req.id);
    expect((await rita.patch(`/api/requisitions/${req.id}`).send({ title: 'Changed after approval' })).status).toBe(409);
    expect((await rita.post(`/api/requisitions/${req.id}/submit`).send()).status).toBe(409);
    expect((await rita.post(`/api/requisitions/${req.id}/archive`).send()).status).toBe(409);
    expect((await stored(req.id)).title).not.toBe('Changed after approval');
  });
});

describe('approve — authorization failures', () => {
  it('403 FORBIDDEN for a requester (they cannot approve, including their own requisition)', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await approve(rita, req.id);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect((await stored(req.id)).status).toBe('SUBMITTED');
    expect(await auditEvents(req.id)).toHaveLength(1);
  });

  it('403 SELF_APPROVAL_FORBIDDEN when an approver owns the requisition (legacy data), even if assigned to themselves', async () => {
    const alanId = await idOf('alan@example.com');
    const row = await prisma.requisition.create({
      data: {
        title: 'Legacy approver-owned', requesterId: alanId, status: 'SUBMITTED', submittedAt: new Date(),
        totalAmount: '10.00', assignedApproverId: alanId, assignedAt: new Date(),
      },
    });
    const res = await approve(alan, row.id);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect((await reject(alan, row.id)).body.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect((await stored(row.id)).status).toBe('SUBMITTED');
  });

  it('403 NOT_ASSIGNED_APPROVER for an approver the requisition is not assigned to', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await approve(bella, req.id);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_ASSIGNED_APPROVER');
    expect((await stored(req.id)).status).toBe('SUBMITTED');
  });

  it('403 NOT_ASSIGNED_APPROVER when nobody is assigned yet (an unassigned requisition cannot be approved)', async () => {
    const req = await createSubmitted(rita);
    const res = await approve(alan, req.id);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_ASSIGNED_APPROVER');
  });

  it('after a re-assignment the previous approver loses the right and the new one gains it', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await rita.post(`/api/requisitions/${req.id}/assign-approver`).send({ approverId: await idOf('bella@example.com') });
    expect((await approve(alan, req.id)).body.code).toBe('NOT_ASSIGNED_APPROVER');
    expect((await approve(bella, req.id)).status).toBe(200);
  });

  it("404 for an approver on someone's DRAFT, and for a requisition that does not exist", async () => {
    const draft = await createDraft(rita);
    expect((await approve(alan, draft.id)).status).toBe(404);
    expect((await approve(alan, '11111111-1111-4111-8111-111111111111')).status).toBe(404);
  });

  it('401 for anonymous, 403 without the CSRF header, 400 for a malformed id', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const anon = await rawRequest(createApp()).post(`/api/requisitions/${req.id}/approve`).set('X-Requested-With', 'XMLHttpRequest');
    expect(anon.status).toBe(401);
    expect((await rawRequest(createApp()).post(`/api/requisitions/${req.id}/approve`)).status).toBe(403);
    expect((await alan.post('/api/requisitions/nope/approve').send({})).status).toBe(400);
  });
});

describe('approve — approval limit', () => {
  it('403 APPROVAL_LIMIT_EXCEEDED when the limit was lowered below the total after assignment (by one cent)', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await prisma.user.update({ where: { email: 'alan@example.com' }, data: { approvalLimit: '4348.46' } });
    const res = await approve(alan, req.id);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('APPROVAL_LIMIT_EXCEEDED');
    const after = await stored(req.id);
    expect(after.status).toBe('SUBMITTED');
    expect(after.decidedAt).toBeNull();
    expect(await auditEvents(req.id)).toHaveLength(1); // only the assignment
  });

  it('uses the limit as it is NOW, not as it was when the session started', async () => {
    const req = await createAssigned(rita, 'alan@example.com', singleLine('20000.00'));
    expect((await approve(alan, req.id)).status).toBe(200); // 20000.00 <= 25000.50
    const big = await createAssigned(rita, 'alan@example.com', singleLine('25000.00'));
    await prisma.user.update({ where: { email: 'alan@example.com' }, data: { approvalLimit: '24999.99' } });
    expect((await approve(alan, big.id)).body.code).toBe('APPROVAL_LIMIT_EXCEEDED');
  });

  it('still lets an approver REJECT a requisition above their limit (the limit only caps approvals)', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await prisma.user.update({ where: { email: 'alan@example.com' }, data: { approvalLimit: '10.00' } });
    const res = await reject(alan, req.id, { reason: 'Too large for me and too expensive' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('REJECTED');
  });
});

describe('approve / reject — invalid transitions', () => {
  it('409 REQUISITION_NOT_SUBMITTED for approve-after-approve, reject-after-approve, approve-after-reject, reject-after-reject', async () => {
    const a = await createAssigned(rita, 'alan@example.com');
    expect((await approve(alan, a.id)).status).toBe(200);
    for (const res of [await approve(alan, a.id), await reject(alan, a.id)]) {
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('REQUISITION_NOT_SUBMITTED');
    }
    expect((await stored(a.id)).status).toBe('APPROVED');

    const r = await createAssigned(rita, 'alan@example.com');
    expect((await reject(alan, r.id)).status).toBe(200);
    for (const res of [await approve(alan, r.id), await reject(alan, r.id)]) {
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('REQUISITION_NOT_SUBMITTED');
    }
    expect((await stored(r.id)).status).toBe('REJECTED');
    // Exactly one decision event each: the failed repeats wrote nothing.
    expect((await auditEvents(a.id)).filter((e) => e.eventType !== 'APPROVER_ASSIGNED')).toHaveLength(1);
    expect((await auditEvents(r.id)).filter((e) => e.eventType !== 'APPROVER_ASSIGNED')).toHaveLength(1);
  });
});

describe('POST /api/requisitions/:id/reject', () => {
  it('rejects with a reason: status, decision metadata and a permanent audit event', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await reject(alan, req.id, { reason: '  Duplicate of REQ-000001  ' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'REJECTED', decisionComment: 'Duplicate of REQ-000001', decidedBy: { email: 'alan@example.com' } });
    const last = (await auditEvents(req.id)).at(-1)!;
    expect(last).toMatchObject({
      eventType: 'REJECTED',
      actorName: 'Alan Approver',
      previousStatus: 'SUBMITTED',
      newStatus: 'REJECTED',
      comment: 'Duplicate of REQ-000001',
    });
  });

  it('400 VALIDATION_ERROR when the reason is missing, blank, too short, too long or not text — and nothing changes', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    for (const body of [{}, { reason: '' }, { reason: '    ' }, { reason: 'no' }, { reason: 'x'.repeat(1001) }, { reason: 42 }, { comment: 'wrong field' }]) {
      const res = await alan.post(`/api/requisitions/${req.id}/reject`).send(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details).toHaveProperty('reason');
    }
    expect((await stored(req.id)).status).toBe('SUBMITTED');
    expect(await auditEvents(req.id)).toHaveLength(1);
  });

  it('accepts a reason of exactly 3 and exactly 1000 characters', async () => {
    const a = await createAssigned(rita, 'alan@example.com');
    expect((await reject(alan, a.id, { reason: 'abc' })).status).toBe(200);
    const b = await createAssigned(rita, 'alan@example.com');
    expect((await reject(alan, b.id, { reason: 'x'.repeat(1000) })).status).toBe(200);
  });

  it('403 for requesters and for non-assigned approvers; 404 for drafts', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    expect((await reject(rita, req.id)).body.code).toBe('FORBIDDEN');
    expect((await reject(sam, req.id)).body.code).toBe('FORBIDDEN');
    expect((await reject(bella, req.id)).body.code).toBe('NOT_ASSIGNED_APPROVER');
    expect((await reject(alan, (await createDraft(rita)).id)).status).toBe(404);
    expect((await stored(req.id)).status).toBe('SUBMITTED');
  });

  it('keeps the reason permanently: the requester reads it through the history even after later activity', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await reject(alan, req.id, { reason: 'Budget frozen until Q3' });
    // Later attempts (all fail) must not alter or remove the stored reason.
    await approve(alan, req.id);
    await rita.post(`/api/requisitions/${req.id}/assign-approver`).send({ approverId: await idOf('bella@example.com') });
    const history = await rita.get(`/api/requisitions/${req.id}/history`);
    const rejected = history.body.data.items.find((e: { eventType: string }) => e.eventType === 'REJECTED');
    expect(rejected.comment).toBe('Budget frozen until Q3');
    expect((await stored(req.id)).decisionComment).toBe('Budget frozen until Q3');
  });
});

describe('GET /api/requisitions/:id/history', () => {
  it('returns the full trail oldest-first with actor, timestamp, statuses and comments', async () => {
    const req = await createSubmitted(rita);
    const alanId = await idOf('alan@example.com');
    const bellaId = await idOf('bella@example.com');
    await rita.post(`/api/requisitions/${req.id}/assign-approver`).send({ approverId: alanId, comment: 'First pick' });
    await rita.post(`/api/requisitions/${req.id}/assign-approver`).send({ approverId: bellaId });
    await reject(bella, req.id, { reason: 'Please resubmit with quotes' });

    const res = await rita.get(`/api/requisitions/${req.id}/history`);
    expect(res.status).toBe(200);
    const items = res.body.data.items;
    // Module 6: the trail now starts with the creation and the submission.
    expect(items.map((e: { eventType: string }) => e.eventType)).toEqual(['CREATED', 'SUBMITTED', 'APPROVER_ASSIGNED', 'APPROVER_ASSIGNED', 'REJECTED']);
    expect(items[2]).toMatchObject({
      actor: { id: await idOf('rita@example.com'), name: 'Rita Requester', role: 'REQUESTER' },
      previousStatus: 'SUBMITTED',
      newStatus: 'SUBMITTED',
      comment: 'First pick',
      assignedApprover: { id: alanId, name: 'Alan Approver' },
      previousAssignedApprover: null,
    });
    expect(items[3].previousAssignedApprover).toEqual({ id: alanId, name: 'Alan Approver' });
    expect(items[4]).toMatchObject({ actor: { id: bellaId, role: 'APPROVER' }, newStatus: 'REJECTED', comment: 'Please resubmit with quotes' });
    const times = items.map((e: { createdAt: string }) => Date.parse(e.createdAt));
    expect(times).toEqual([...times].sort((x, y) => x - y));
    for (const t of times) expect(t).not.toBeNaN();
  });

  it('has no workflow events (assignment / decision) yet for a freshly submitted requisition: only creation and submission', async () => {
    const req = await createSubmitted(rita);
    const items = (await rita.get(`/api/requisitions/${req.id}/history`)).body.data.items;
    expect(items.map((e: { eventType: string }) => e.eventType)).toEqual(['CREATED', 'SUBMITTED']);
  });

  it('is visible to the owner and to approvers, hidden (404) from other requesters and from approvers for drafts', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    expect((await rita.get(`/api/requisitions/${req.id}/history`)).status).toBe(200);
    expect((await bella.get(`/api/requisitions/${req.id}/history`)).status).toBe(200);
    expect((await sam.get(`/api/requisitions/${req.id}/history`)).status).toBe(404);
    const draft = await createDraft(rita);
    expect((await alan.get(`/api/requisitions/${draft.id}/history`)).status).toBe(404);
    expect((await rita.get('/api/requisitions/nope/history')).status).toBe(400);
  });

  it('keeps the actor name as it was at the time, even if the profile changes later', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await prisma.user.update({ where: { email: 'rita@example.com' }, data: { name: 'Rita Renamed' } });
    const res = await rita.get(`/api/requisitions/${req.id}/history`);
    expect(res.body.data.items[0].actor.name).toBe('Rita Requester');
  });
});
