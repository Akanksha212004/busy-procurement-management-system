import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { auditEvents, createAssigned, idOf } from './helpers/approval';
import { signIn, type Client } from './helpers/requisition';

/**
 * These fire genuinely parallel HTTP requests (separate sessions, one connection pool) at the same
 * requisition. The row lock + guarded UPDATE must make exactly one of them win and leave the
 * database consistent with what each caller was told.
 */
let rita: Client;
let alan: Client;
let alan2: Client; // a second browser session of the same approver
let bella: Client;

const approve = (c: Client, id: string) => c.post(`/api/requisitions/${id}/approve`).send({});
const reject = (c: Client, id: string) => c.post(`/api/requisitions/${id}/reject`).send({ reason: 'Rejected in a race' });
const decisionEvents = (id: string) => prisma.requisitionAuditEvent.findMany({ where: { requisitionId: id, eventType: { in: ['APPROVED', 'REJECTED'] } } });

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com');
  await makeApprover('bella@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  alan2 = await signIn('alan@example.com', APPROVER_PASSWORD);
  bella = await signIn('bella@example.com', APPROVER_PASSWORD);
});

describe('concurrent decisions on one requisition', () => {
  it('two simultaneous approvals: exactly one 200, one 409, one decision event', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const [a, b] = await Promise.all([approve(alan, req.id), approve(alan2, req.id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(loser.body.code).toBe('REQUISITION_NOT_SUBMITTED');
    expect(await decisionEvents(req.id)).toHaveLength(1);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } })).status).toBe('APPROVED');
  });

  it('approve racing reject: exactly one wins and the stored state matches the winner and the audit trail', async () => {
    for (let round = 0; round < 5; round++) {
      const req = await createAssigned(rita, 'alan@example.com');
      const [a, r] = await Promise.all([approve(alan, req.id), reject(alan2, req.id)]);
      expect([a.status, r.status].filter((s) => s === 200)).toHaveLength(1);
      expect([a.status, r.status].filter((s) => s === 409)).toHaveLength(1);
      const row = await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } });
      const events = await decisionEvents(req.id);
      expect(events).toHaveLength(1);
      expect(row.status).toBe(events[0]!.newStatus);
      expect(row.status).toBe(a.status === 200 ? 'APPROVED' : 'REJECTED');
      expect(row.decisionComment).toBe(events[0]!.comment);
    }
  });

  it('eight simultaneous approvals produce one success and seven conflicts', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const clients = [alan, alan2, alan, alan2, alan, alan2, alan, alan2];
    const results = await Promise.all(clients.map((c) => approve(c, req.id)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(7);
    expect(results.every((r) => r.status === 200 || r.status === 409)).toBe(true);
    expect(await decisionEvents(req.id)).toHaveLength(1);
  });

  it('simultaneous decisions by the assigned approver and a non-assigned approver: only the assigned one can succeed', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const [a, b] = await Promise.all([approve(alan, req.id), approve(bella, req.id)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(403);
    expect(b.body.code).toBe('NOT_ASSIGNED_APPROVER');
  });
});

describe('concurrent assignment and decision', () => {
  it('re-assignment racing an approval is serialised: either the approval wins (assignment 409) or the assignment wins (approval 403)', async () => {
    const bellaId = await idOf('bella@example.com');
    for (let round = 0; round < 6; round++) {
      const req = await createAssigned(rita, 'alan@example.com');
      const [assign, decision] = await Promise.all([
        rita.post(`/api/requisitions/${req.id}/assign-approver`).send({ approverId: bellaId }),
        approve(alan, req.id),
      ]);
      const row = await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } });
      const events = await auditEvents(req.id);
      if (decision.status === 200) {
        // Approval first: the requisition is final, so the later assignment must have been refused.
        expect(assign.status).toBe(409);
        expect(assign.body.code).toBe('REQUISITION_NOT_SUBMITTED');
        expect(row.status).toBe('APPROVED');
        expect(row.assignedApproverId).toBe(await idOf('alan@example.com'));
        expect(events.map((e) => e.eventType)).toEqual(['APPROVER_ASSIGNED', 'APPROVED']);
      } else {
        // Assignment first: Alan lost the right to decide before he could.
        expect(assign.status).toBe(200);
        expect(decision.status).toBe(403);
        expect(decision.body.code).toBe('NOT_ASSIGNED_APPROVER');
        expect(row.status).toBe('SUBMITTED');
        expect(row.assignedApproverId).toBe(bellaId);
        expect(events.map((e) => e.eventType)).toEqual(['APPROVER_ASSIGNED', 'APPROVER_ASSIGNED']);
      }
    }
  });

  it('two simultaneous assignments to different approvers: both are recorded in order and the last writer is the stored approver', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const bellaId = await idOf('bella@example.com');
    await makeApprover('cara@example.com');
    const caraId = await idOf('cara@example.com');
    const [x, y] = await Promise.all([
      rita.post(`/api/requisitions/${req.id}/assign-approver`).send({ approverId: bellaId }),
      rita.post(`/api/requisitions/${req.id}/assign-approver`).send({ approverId: caraId }),
    ]);
    expect(x.status).toBe(200);
    expect(y.status).toBe(200);
    const events = await auditEvents(req.id);
    expect(events).toHaveLength(3);
    const last = events.at(-1)!;
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: req.id } })).assignedApproverId).toBe(last.assignedApproverId);
    // History is a consistent chain: each event's "previous approver" is the previous event's approver.
    for (let i = 1; i < events.length; i++) expect(events[i]!.previousAssignedApproverId).toBe(events[i - 1]!.assignedApproverId);
  });
});

describe('concurrent bulk approvals', () => {
  it('two overlapping bulk requests approve every requisition exactly once between them', async () => {
    const reqs = [];
    for (let i = 0; i < 6; i++) reqs.push(await createAssigned(rita, 'alan@example.com'));
    const ids = reqs.map((r) => r.id);
    const [x, y] = await Promise.all([
      alan.post('/api/requisitions/bulk-approve').send({ ids }),
      alan2.post('/api/requisitions/bulk-approve').send({ ids: [...ids].reverse() }),
    ]);
    expect(x.status).toBe(200);
    expect(y.status).toBe(200);
    // Every requisition succeeded in exactly one of the two responses, and failed (409) in the other.
    const outcome = new Map<string, { ok: number; conflict: number }>(ids.map((id) => [id, { ok: 0, conflict: 0 }]));
    for (const res of [x, y]) {
      for (const item of res.body.data.results as Array<{ id: string; success: boolean; error?: { code: string } }>) {
        const o = outcome.get(item.id)!;
        if (item.success) o.ok++;
        else if (item.error?.code === 'REQUISITION_NOT_SUBMITTED') o.conflict++;
        else throw new Error(`unexpected failure ${JSON.stringify(item)}`);
      }
    }
    for (const id of ids) {
      expect(outcome.get(id)).toEqual({ ok: 1, conflict: 1 });
      expect(await decisionEvents(id)).toHaveLength(1);
      expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('APPROVED');
    }
    expect(x.body.data.succeeded + y.body.data.succeeded).toBe(6);
  });
});
