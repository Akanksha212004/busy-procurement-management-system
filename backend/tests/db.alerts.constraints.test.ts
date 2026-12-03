import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { buildWorld, type World } from './helpers/module5';
import { createSubmitted } from './helpers/approval';
import { dayOffset, orderedWithDates } from './helpers/module6';

/** The database enforces the Module 6 rules by itself, whatever the application does. */
let w: World;
beforeEach(async () => {
  w = await buildWorld();
});

const dismissalData = (requisitionId: string, revision: number, over: Record<string, unknown> = {}) => ({
  requisitionId, dueDateRevision: revision, dueDate: new Date(`${dayOffset(1)}T00:00:00.000Z`),
  dismissedById: w.ids.alan, dismisserName: 'Alan Approver', dismisserRole: 'APPROVER' as const, ...over,
});

describe('requisition_alert_dismissals', () => {
  it('has RLS enabled with no policies, like every other table', async () => {
    const rls = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`SELECT relrowsecurity FROM pg_class WHERE relname='requisition_alert_dismissals' AND relnamespace='public'::regnamespace`;
    expect(rls[0]?.relrowsecurity).toBe(true);
    const policies = await prisma.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM pg_policies WHERE tablename='requisition_alert_dismissals'`;
    expect(Number(policies[0]?.count)).toBe(0);
  });

  it('allows one dismissal per requisition per revision (unique), only for the current revision of an ORDERED requisition', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    const revision = (await prisma.requisition.findUniqueOrThrow({ where: { id } })).dueDateRevision;
    await expect(prisma.requisitionAlertDismissal.create({ data: dismissalData(id, revision + 1) })).rejects.toThrow(/stale dismissal/);
    await prisma.requisitionAlertDismissal.create({ data: dismissalData(id, revision) });
    await expect(prisma.requisitionAlertDismissal.create({ data: dismissalData(id, revision) })).rejects.toThrow(/Unique constraint|unique/i);
    const submitted = await createSubmitted(w.rita);
    await expect(prisma.requisitionAlertDismissal.create({ data: dismissalData(submitted.id, 0) })).rejects.toThrow(/ORDERED/);
  });

  it('only approvers, never a blank comment, never a negative revision', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    const revision = (await prisma.requisition.findUniqueOrThrow({ where: { id } })).dueDateRevision;
    await expect(prisma.requisitionAlertDismissal.create({ data: dismissalData(id, revision, { dismissedById: w.ids.rita, dismisserRole: 'REQUESTER' }) })).rejects.toThrow(/role_chk/);
    await expect(prisma.requisitionAlertDismissal.create({ data: dismissalData(id, revision, { comment: '   ' }) })).rejects.toThrow(/comment_not_blank_chk/);
    await expect(prisma.requisitionAlertDismissal.create({ data: dismissalData(id, -1) })).rejects.toThrow();
  });

  it('is append-only and cannot be cascaded away with its requisition or approver', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(1) });
    const revision = (await prisma.requisition.findUniqueOrThrow({ where: { id } })).dueDateRevision;
    const row = await prisma.requisitionAlertDismissal.create({ data: dismissalData(id, revision) });
    await expect(prisma.requisitionAlertDismissal.update({ where: { id: row.id }, data: { comment: 'edited' } })).rejects.toThrow(/append-only/);
    await expect(prisma.requisitionAlertDismissal.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    await expect(prisma.requisitionAlertDismissal.deleteMany()).rejects.toThrow(/append-only/);
    await expect(prisma.requisition.delete({ where: { id } })).rejects.toThrow();
    await expect(prisma.user.delete({ where: { id: w.ids.alan } })).rejects.toThrow();
  });
});

describe('audit events for the new types', () => {
  const base = (requisitionId: string) => ({ requisitionId, actorId: w.ids.rita, actorName: 'Rita', actorRole: 'REQUESTER' as const });

  it('each type may only record its own transition', async () => {
    const draft = await createSubmitted(w.rita);
    const bad: Array<[string, 'DRAFT' | 'SUBMITTED' | 'ORDERED' | 'RECEIVED', 'DRAFT' | 'SUBMITTED' | 'ORDERED' | 'RECEIVED']> = [
      ['CREATED', 'DRAFT', 'SUBMITTED'], ['EDITED', 'SUBMITTED', 'SUBMITTED'], ['SUBMITTED', 'DRAFT', 'DRAFT'],
      ['PARTIALLY_RECEIVED', 'ORDERED', 'RECEIVED'], ['PARTIALLY_RECEIVED', 'SUBMITTED', 'SUBMITTED'],
      ['DELIVERY_DATE_CHANGED', 'DRAFT', 'DRAFT'], ['ALERT_DISMISSED', 'SUBMITTED', 'SUBMITTED'], ['RECEIVED', 'ORDERED', 'ORDERED'],
    ];
    for (const [eventType, previousStatus, newStatus] of bad) {
      await expect(
        prisma.requisitionAuditEvent.create({ data: { ...base(draft.id), eventType: eventType as 'CREATED', previousStatus, newStatus } }),
        `${eventType} ${previousStatus}->${newStatus}`,
      ).rejects.toThrow(/transition_chk/);
    }
    for (const [eventType, previousStatus, newStatus] of [['EDITED', 'DRAFT', 'DRAFT'], ['PARTIALLY_RECEIVED', 'ORDERED', 'ORDERED'], ['ALERT_DISMISSED', 'ORDERED', 'ORDERED']] as const) {
      await prisma.requisitionAuditEvent.create({ data: { ...base(draft.id), eventType, previousStatus, newStatus } });
    }
  });

  it('details must be a JSON object', async () => {
    const draft = await createSubmitted(w.rita);
    const data = { ...base(draft.id), eventType: 'EDITED' as const, previousStatus: 'DRAFT' as const, newStatus: 'DRAFT' as const };
    await expect(prisma.requisitionAuditEvent.create({ data: { ...data, details: [1, 2] } })).rejects.toThrow(/details_object_chk/);
    await expect(prisma.requisitionAuditEvent.create({ data: { ...data, details: 'text' } })).rejects.toThrow(/details_object_chk/);
    await prisma.requisitionAuditEvent.create({ data: { ...data, details: { ok: true } } });
  });
});
