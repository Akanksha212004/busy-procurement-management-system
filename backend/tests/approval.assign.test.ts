import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { rawRequest } from './helpers/http';
import { createApp } from '../src/app';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { assignTo, auditEvents, createAssigned, createSubmitted, idOf, singleLine } from './helpers/approval';
import { createDraft, signIn, type Client } from './helpers/requisition';

let rita: Client;
let sam: Client;
let alan: Client;
let bella: Client;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeRequester('sam@example.com');
  await makeApprover('alan@example.com'); // limit 25000.50
  await makeApprover('bella@example.com'); // limit 25000.50
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  sam = await signIn('sam@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  bella = await signIn('bella@example.com', APPROVER_PASSWORD);
});

describe('POST /api/requisitions/:id/assign-approver — success', () => {
  it('lets the owner assign an eligible approver and records the audit event', async () => {
    const req = await createSubmitted(rita);
    const alanId = await idOf('alan@example.com');
    const res = await assignTo(rita, req.id, alanId, '  Please review this week  ');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: req.id,
      status: 'SUBMITTED',
      assignedApprover: { id: alanId, name: 'Alan Approver', email: 'alan@example.com' },
      decidedAt: null,
      decidedBy: null,
      decisionComment: null,
    });
    expect(Date.parse(res.body.data.assignedAt)).not.toBeNaN();

    const events = await auditEvents(req.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventType: 'APPROVER_ASSIGNED',
      actorId: await idOf('rita@example.com'),
      actorName: 'Rita Requester',
      actorRole: 'REQUESTER',
      previousStatus: 'SUBMITTED',
      newStatus: 'SUBMITTED',
      comment: 'Please review this week',
      assignedApproverId: alanId,
      previousAssignedApproverId: null,
    });
  });

  it('stores a null comment when none is given', async () => {
    const req = await createSubmitted(rita);
    await assignTo(rita, req.id, await idOf('alan@example.com'));
    expect((await auditEvents(req.id))[0]!.comment).toBeNull();
  });

  it('allows an approver whose limit equals the total exactly', async () => {
    await makeApprover('exact@example.com', '4348.47');
    const req = await createSubmitted(rita);
    const res = await assignTo(rita, req.id, await idOf('exact@example.com'));
    expect(res.status).toBe(200);
  });

  it('re-assigns to a different approver, keeping the earlier event and recording the previous approver', async () => {
    const req = await createSubmitted(rita);
    const alanId = await idOf('alan@example.com');
    const bellaId = await idOf('bella@example.com');
    await assignTo(rita, req.id, alanId);
    const res = await assignTo(rita, req.id, bellaId, 'Alan is away');
    expect(res.status).toBe(200);
    expect(res.body.data.assignedApprover.id).toBe(bellaId);

    const events = await auditEvents(req.id);
    expect(events.map((e) => [e.assignedApproverId, e.previousAssignedApproverId, e.comment])).toEqual([
      [alanId, null, null],
      [bellaId, alanId, 'Alan is away'],
    ]);
  });

  it('lets the currently assigned approver hand the requisition to another approver', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await assignTo(alan, req.id, await idOf('bella@example.com'), 'Delegating');
    expect(res.status).toBe(200);
    const last = (await auditEvents(req.id)).at(-1)!;
    expect(last).toMatchObject({ actorName: 'Alan Approver', actorRole: 'APPROVER', eventType: 'APPROVER_ASSIGNED' });
  });

  it('shows the assignment on the detail and list endpoints and supports the assignedToMe filter', async () => {
    const mine = await createAssigned(rita, 'alan@example.com');
    await createAssigned(rita, 'bella@example.com');
    await createSubmitted(rita); // unassigned
    const detail = await alan.get(`/api/requisitions/${mine.id}`);
    expect(detail.body.data.assignedApprover.email).toBe('alan@example.com');
    const inbox = await alan.get('/api/requisitions?assignedToMe=true');
    expect(inbox.status).toBe(200);
    expect(inbox.body.data.items.map((r: { id: string }) => r.id)).toEqual([mine.id]);
  });
});

describe('POST /api/requisitions/:id/assign-approver — who may assign', () => {
  it('403 NOT_AUTHORIZED_TO_ASSIGN for an approver who is neither the requester nor the current approver', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await assignTo(bella, req.id, await idOf('bella@example.com'));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_AUTHORIZED_TO_ASSIGN');
    expect((await auditEvents(req.id)).length).toBe(1);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } })).assignedApproverId).toBe(await idOf('alan@example.com'));
  });

  it('403 for an approver when nobody is assigned yet', async () => {
    const req = await createSubmitted(rita);
    const res = await assignTo(alan, req.id, await idOf('alan@example.com'));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_AUTHORIZED_TO_ASSIGN');
  });

  it("404 for another requester (someone else's requisition does not exist for them)", async () => {
    const req = await createSubmitted(rita);
    const res = await assignTo(sam, req.id, await idOf('alan@example.com'));
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('REQUISITION_NOT_FOUND');
  });

  it('401 without a session (and the CSRF guard still applies)', async () => {
    const req = await createSubmitted(rita);
    const body = { approverId: await idOf('alan@example.com') };
    const anon = await rawRequest(createApp()).post(`/api/requisitions/${req.id}/assign-approver`).set('X-Requested-With', 'XMLHttpRequest').send(body);
    expect(anon.status).toBe(401);
    // Without the CSRF header the Module 1 guard answers first.
    const noCsrf = await rawRequest(createApp()).post(`/api/requisitions/${req.id}/assign-approver`).send(body);
    expect(noCsrf.status).toBe(403);
  });
});

describe('POST /api/requisitions/:id/assign-approver — state rules', () => {
  it('409 REQUISITION_NOT_SUBMITTED for the owner of a DRAFT', async () => {
    const draft = await createDraft(rita);
    const res = await assignTo(rita, draft.id, await idOf('alan@example.com'));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_NOT_SUBMITTED');
  });

  it("404 for an approver trying to assign on someone's DRAFT (drafts are invisible to approvers)", async () => {
    const draft = await createDraft(rita);
    const res = await assignTo(alan, draft.id, await idOf('alan@example.com'));
    expect(res.status).toBe(404);
  });

  it('409 once the requisition has been approved or rejected', async () => {
    const approved = await createAssigned(rita, 'alan@example.com');
    await alan.post(`/api/requisitions/${approved.id}/approve`).send({});
    const rejected = await createAssigned(rita, 'alan@example.com');
    await alan.post(`/api/requisitions/${rejected.id}/reject`).send({ reason: 'Not needed' });
    for (const id of [approved.id, rejected.id]) {
      const res = await assignTo(rita, id, await idOf('bella@example.com'));
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('REQUISITION_NOT_SUBMITTED');
    }
  });

  it('409 APPROVER_ALREADY_ASSIGNED and no duplicate audit event when re-assigning the same approver', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await assignTo(rita, req.id, await idOf('alan@example.com'));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('APPROVER_ALREADY_ASSIGNED');
    expect(await auditEvents(req.id)).toHaveLength(1);
  });
});

describe('POST /api/requisitions/:id/assign-approver — approver eligibility', () => {
  it('400 INVALID_APPROVER when the target is a requester', async () => {
    const req = await createSubmitted(rita);
    const res = await assignTo(rita, req.id, await idOf('sam@example.com'));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_APPROVER');
    expect(res.body.details).toHaveProperty('approverId');
    expect(await auditEvents(req.id)).toHaveLength(0);
  });

  it('400 INVALID_APPROVER when the user does not exist', async () => {
    const req = await createSubmitted(rita);
    const res = await assignTo(rita, req.id, '11111111-1111-4111-8111-111111111111');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_APPROVER');
  });

  it('400 APPROVER_LIMIT_INSUFFICIENT when the total is above the approver’s limit (even by one cent)', async () => {
    await makeApprover('low@example.com', '4348.46');
    const req = await createSubmitted(rita);
    const res = await assignTo(rita, req.id, await idOf('low@example.com'));
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('APPROVER_LIMIT_INSUFFICIENT');
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } })).assignedApproverId).toBeNull();
  });

  it('400 INVALID_APPROVER when an approver-owned requisition is assigned to its own requester', async () => {
    const alanId = await idOf('alan@example.com');
    // Approvers cannot create requisitions through the API any more; legacy / seeded data can still exist.
    const row = await prisma.requisition.create({
      data: { title: 'Legacy approver-owned', requesterId: alanId, status: 'SUBMITTED', submittedAt: new Date(), totalAmount: '10.00' },
    });
    const res = await assignTo(alan, row.id, alanId);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_APPROVER');
  });
});

describe('POST /api/requisitions/:id/assign-approver — validation', () => {
  it('400 for a missing / malformed approverId and an over-long comment', async () => {
    const req = await createSubmitted(rita);
    for (const body of [{}, { approverId: 'nope' }, { approverId: 123 }, { approverId: await idOf('alan@example.com'), comment: 'x'.repeat(1001) }]) {
      const res = await rita.post(`/api/requisitions/${req.id}/assign-approver`).send(body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
    expect(await auditEvents(req.id)).toHaveLength(0);
  });

  it('400 for a malformed requisition id', async () => {
    const res = await assignTo(rita, 'not-a-uuid', await idOf('alan@example.com'));
    expect(res.status).toBe(400);
  });
});

describe('GET /api/requisitions/:id/eligible-approvers', () => {
  it('lists approvers whose limit covers the total, by name, excluding ones that are too low', async () => {
    await prisma.user.update({ where: { email: 'bella@example.com' }, data: { name: 'Bella Approver' } });
    await makeApprover('low@example.com', '100.00');
    const req = await createSubmitted(rita);
    const res = await rita.get(`/api/requisitions/${req.id}/eligible-approvers`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((a: { email: string }) => a.email)).toEqual(['alan@example.com', 'bella@example.com']);
    expect(res.body.data[0]).toEqual({
      id: await idOf('alan@example.com'),
      name: 'Alan Approver',
      email: 'alan@example.com',
      department: '',
      approvalLimit: 25000.5,
    });
  });

  it('is limited to the owner / current approver, and only for submitted requisitions', async () => {
    const draft = await createDraft(rita);
    expect((await rita.get(`/api/requisitions/${draft.id}/eligible-approvers`)).status).toBe(409);
    const req = await createAssigned(rita, 'alan@example.com');
    expect((await alan.get(`/api/requisitions/${req.id}/eligible-approvers`)).status).toBe(200);
    expect((await bella.get(`/api/requisitions/${req.id}/eligible-approvers`)).status).toBe(403);
    expect((await sam.get(`/api/requisitions/${req.id}/eligible-approvers`)).status).toBe(404);
  });

  it('is empty when nobody can cover the total', async () => {
    const req = await createSubmitted(rita, singleLine('30000.00'));
    const res = await rita.get(`/api/requisitions/${req.id}/eligible-approvers`);
    expect(res.body.data).toEqual([]);
    expect((await assignTo(rita, req.id, await idOf('alan@example.com'))).body.code).toBe('APPROVER_LIMIT_INSUFFICIENT');
  });
});
