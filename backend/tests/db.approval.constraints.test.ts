import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { auditEvents, createAssigned, idOf } from './helpers/approval';
import { signIn, type Client } from './helpers/requisition';

/** Database-enforced guarantees: they hold even for code that bypasses the API. */
let rita: Client;
let alan: Client;
let ritaId: string;
let alanId: string;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  ritaId = await idOf('rita@example.com');
  alanId = await idOf('alan@example.com');
});

const submittedRow = (extra: Record<string, unknown> = {}) =>
  prisma.requisition.create({
    data: { title: 'Row under test', requesterId: ritaId, status: 'SUBMITTED', submittedAt: new Date(), totalAmount: '10.00', ...extra },
  });

describe('audit history is append-only', () => {
  it('rejects UPDATE of an existing event (even of a harmless column)', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const [event] = await auditEvents(req.id);
    await expect(prisma.requisitionAuditEvent.update({ where: { id: event!.id }, data: { comment: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`UPDATE requisition_audit_events SET actor_name = 'Mallory' WHERE id = ${event!.id}::uuid`).rejects.toThrow(/append-only/);
    expect((await auditEvents(req.id))[0]!.actorName).toBe('Rita Requester');
  });

  it('rejects DELETE of events, single or bulk', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await alan.post(`/api/requisitions/${req.id}/reject`).send({ reason: 'Not now' });
    const [event] = await auditEvents(req.id);
    await expect(prisma.requisitionAuditEvent.delete({ where: { id: event!.id } })).rejects.toThrow(/append-only/);
    await expect(prisma.requisitionAuditEvent.deleteMany({ where: { requisitionId: req.id } })).rejects.toThrow(/append-only/);
    expect(await auditEvents(req.id)).toHaveLength(2);
  });

  it('refuses to delete a requisition (or user) that has history, so history cannot be cascaded away', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await expect(prisma.requisition.delete({ where: { id: req.id } })).rejects.toThrow();
    await expect(prisma.user.delete({ where: { id: alanId } })).rejects.toThrow();
    expect(await auditEvents(req.id)).toHaveLength(1);
  });

  it('earlier events are untouched after later workflow activity', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const before = (await auditEvents(req.id))[0]!;
    await alan.post(`/api/requisitions/${req.id}/approve`).send({ comment: 'ok' });
    const events = await auditEvents(req.id);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual(before);
  });
});

describe('requisition state CHECK constraints', () => {
  it('a DRAFT cannot have an assigned approver', async () => {
    await expect(
      prisma.requisition.create({ data: { title: 'Draft', requesterId: ritaId, assignedApproverId: alanId, assignedAt: new Date() } }),
    ).rejects.toThrow(/requisitions_assignment_state_chk/);
  });

  it('assigned_approver_id and assigned_at must be set together', async () => {
    await expect(submittedRow({ assignedApproverId: alanId })).rejects.toThrow(/requisitions_assignment_pair_chk/);
    await expect(submittedRow({ assignedAt: new Date() })).rejects.toThrow(/requisitions_assignment_pair_chk/);
    await expect(submittedRow({ assignedApproverId: alanId, assignedAt: new Date() })).resolves.toBeTruthy();
  });

  it('APPROVED / REJECTED need decided_at and decided_by; SUBMITTED must not have them', async () => {
    await expect(submittedRow({ status: 'APPROVED' })).rejects.toThrow(/requisitions_decision_state_chk/);
    await expect(submittedRow({ status: 'APPROVED', decidedAt: new Date() })).rejects.toThrow(/requisitions_decision_state_chk/);
    await expect(submittedRow({ decidedAt: new Date(), decidedById: alanId })).rejects.toThrow(/requisitions_decision_state_chk/);
    await expect(submittedRow({ decisionComment: 'early comment' })).rejects.toThrow(/requisitions_decision_state_chk/);
    await expect(submittedRow({ status: 'APPROVED', decidedAt: new Date(), decidedById: alanId })).resolves.toBeTruthy();
  });

  it('REJECTED needs a real reason (not null, blank or tiny)', async () => {
    const base = { status: 'REJECTED', decidedAt: new Date(), decidedById: alanId };
    await expect(submittedRow(base)).rejects.toThrow(/requisitions_rejection_reason_chk|requisitions_decision_state_chk/);
    await expect(submittedRow({ ...base, decisionComment: '   ' })).rejects.toThrow(/requisitions_rejection_reason_chk/);
    await expect(submittedRow({ ...base, decisionComment: 'no' })).rejects.toThrow(/requisitions_rejection_reason_chk/);
    await expect(submittedRow({ ...base, decisionComment: 'Duplicate order' })).resolves.toBeTruthy();
  });

  it('APPROVED / REJECTED still need submitted_at and a positive total (Module 2 rule extends to them)', async () => {
    await expect(
      prisma.requisition.create({
        data: { title: 'No total', requesterId: ritaId, status: 'APPROVED', submittedAt: new Date(), decidedAt: new Date(), decidedById: alanId },
      }),
    ).rejects.toThrow(/requisitions_submitted_state_chk/);
  });
});

describe('audit event CHECK constraints', () => {
  const base = async () => {
    const row = await submittedRow({ assignedApproverId: alanId, assignedAt: new Date() });
    return { requisitionId: row.id, actorId: alanId, actorName: 'Alan Approver', actorRole: 'APPROVER' as const };
  };

  it('a REJECTED event must carry a reason', async () => {
    const b = await base();
    const rejected = { ...b, eventType: 'REJECTED' as const, previousStatus: 'SUBMITTED' as const, newStatus: 'REJECTED' as const };
    await expect(prisma.requisitionAuditEvent.create({ data: rejected })).rejects.toThrow(/requisition_audit_events_rejection_reason_chk/);
    await expect(prisma.requisitionAuditEvent.create({ data: { ...rejected, comment: '  ' } })).rejects.toThrow(/requisition_audit_events_rejection_reason_chk/);
    await expect(prisma.requisitionAuditEvent.create({ data: { ...rejected, comment: 'Too expensive' } })).resolves.toBeTruthy();
  });

  it('only the legal transitions can be recorded', async () => {
    const b = await base();
    const bad = [
      { eventType: 'APPROVED' as const, previousStatus: 'DRAFT' as const, newStatus: 'APPROVED' as const },
      { eventType: 'APPROVED' as const, previousStatus: 'SUBMITTED' as const, newStatus: 'REJECTED' as const },
      { eventType: 'REJECTED' as const, previousStatus: 'APPROVED' as const, newStatus: 'REJECTED' as const, comment: 'valid reason' },
      { eventType: 'APPROVER_ASSIGNED' as const, previousStatus: 'SUBMITTED' as const, newStatus: 'APPROVED' as const, assignedApproverId: alanId },
      { eventType: 'APPROVER_ASSIGNED' as const, previousStatus: 'SUBMITTED' as const, newStatus: 'SUBMITTED' as const }, // no approver named
    ];
    for (const data of bad) {
      await expect(prisma.requisitionAuditEvent.create({ data: { ...b, ...data } })).rejects.toThrow(/requisition_audit_events_transition_chk|rejection_reason_chk/);
    }
    await expect(
      prisma.requisitionAuditEvent.create({ data: { ...b, eventType: 'APPROVED', previousStatus: 'SUBMITTED', newStatus: 'APPROVED' } }),
    ).resolves.toBeTruthy();
  });
});

describe('lock-down', () => {
  it('has row level security enabled on the audit table, like the other tables', async () => {
    const rows = await prisma.$queryRaw<Array<{ relrowsecurity: boolean }>>`
      SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname = 'requisition_audit_events' AND n.nspname = 'public'`;
    expect(rows).toEqual([{ relrowsecurity: true }]);
  });
});
