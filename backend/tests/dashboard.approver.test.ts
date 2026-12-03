import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createDraft } from './helpers/requisition';
import {
  DAY_MS,
  buildWorld,
  createApprovedReq,
  createAssigned,
  createSubmitted,
  dayOffset,
  firstLineId,
  orderedSingleLine,
  receiveQty,
  setExpectedDelivery,
  singleLine,
  type World,
} from './helpers/module5';

let w: World;

beforeEach(async () => {
  w = await buildWorld();
});

describe('GET /api/dashboard/approver', () => {
  it('returns zeroed statistics when there is no work', async () => {
    const res = await w.alan.get('/api/dashboard/approver');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.role).toBe('APPROVER');
    expect(d.approvalLimit).toBe(25000.5);
    expect(d.queue).toEqual({
      assignedToMe: { count: 0, amount: 0 },
      overMyLimit: 0,
      unassigned: { count: 0, amount: 0 },
      oldestAssigned: [],
    });
    expect(d.decisions.allTime).toEqual({ approved: 0, rejected: 0 });
    expect(d.decisions.recent).toEqual([]);
    expect(d.pipeline.total).toBe(0);
    expect(d.commitments.open.requisitions).toBe(0);
  });

  it('counts my queue, the unassigned pool and what is assigned to other approvers separately', async () => {
    await createAssigned(w.rita, 'alan@example.com', { title: 'For Alan 1' }); // 4348.47
    await createAssigned(w.sam, 'alan@example.com', { title: 'For Alan 2' }); // 4348.47
    await createAssigned(w.rita, 'bea@example.com', { title: 'For Bea' });
    await createSubmitted(w.sam, { title: 'Nobody yet' });
    await createDraft(w.rita, { title: 'Draft stays invisible' });

    const d = (await w.alan.get('/api/dashboard/approver')).body.data;
    expect(d.queue.assignedToMe).toEqual({ count: 2, amount: 8696.94 });
    expect(d.queue.unassigned).toEqual({ count: 1, amount: 4348.47 });
    expect(d.queue.oldestAssigned.map((r: { title: string }) => r.title)).toEqual(['For Alan 1', 'For Alan 2']);
    expect(d.queue.oldestAssigned.every((r: { assignedApprover: { id: string } }) => r.assignedApprover.id === w.ids.alan)).toBe(true);

    // Pipeline = everything non-draft (4 submitted); the draft is not visible to approvers.
    expect(d.pipeline.total).toBe(4);
    expect(d.pipeline.byStatus.SUBMITTED.count).toBe(4);
    expect(d.pipeline.byStatus.DRAFT.count).toBe(0);

    const bea = (await w.bea.get('/api/dashboard/approver')).body.data;
    expect(bea.queue.assignedToMe.count).toBe(1);
    expect(bea.queue.unassigned.count).toBe(1);
  });

  it('orders my oldest assigned requisitions by submission time and caps the list at five', async () => {
    const ids: string[] = [];
    for (let i = 1; i <= 7; i++) ids.push((await createAssigned(w.rita, 'alan@example.com', { title: `Queue ${i}` })).id);
    // Make #7 the oldest submission.
    await prisma.requisition.update({ where: { id: ids[6] as string }, data: { submittedAt: new Date(Date.now() - 30 * DAY_MS) } });
    const d = (await w.alan.get('/api/dashboard/approver')).body.data;
    expect(d.queue.assignedToMe.count).toBe(7);
    expect(d.queue.oldestAssigned).toHaveLength(5);
    expect(d.queue.oldestAssigned[0].title).toBe('Queue 7');
  });

  it('counts queue items above my approval limit (limit lowered after assignment)', async () => {
    await createAssigned(w.rita, 'alan@example.com', singleLine('20000.00', 'Large'));
    await createAssigned(w.rita, 'alan@example.com', singleLine('100.00', 'Small'));
    await prisma.user.update({ where: { id: w.ids.alan }, data: { approvalLimit: '5000.00' } });
    const d = (await w.alan.get('/api/dashboard/approver')).body.data;
    expect(d.approvalLimit).toBe(5000);
    expect(d.queue.assignedToMe.count).toBe(2);
    expect(d.queue.overMyLimit).toBe(1);
  });

  it('tallies only MY decisions from the audit trail, with a 30-day window and recent decisions', async () => {
    const a = await createAssigned(w.rita, 'alan@example.com', { title: 'Approved by Alan' });
    const r = await createAssigned(w.sam, 'alan@example.com', { title: 'Rejected by Alan' });
    const b = await createAssigned(w.rita, 'bea@example.com', { title: 'Approved by Bea' });
    expect((await w.alan.post(`/api/requisitions/${a.id}/approve`).send({})).status).toBe(200);
    expect((await w.alan.post(`/api/requisitions/${r.id}/reject`).send({ reason: 'No budget' })).status).toBe(200);
    expect((await w.bea.post(`/api/requisitions/${b.id}/approve`).send({})).status).toBe(200);

    // A decision from long ago (audit rows are append-only, but inserting a historical one is allowed).
    const old = await createAssigned(w.sam, 'alan@example.com', { title: 'Old decision' });
    await prisma.requisitionAuditEvent.create({
      data: {
        requisitionId: old.id,
        eventType: 'APPROVED',
        actorId: w.ids.alan,
        actorName: 'Alan Approver',
        actorRole: 'APPROVER',
        previousStatus: 'SUBMITTED',
        newStatus: 'APPROVED',
        createdAt: new Date(Date.now() - 90 * DAY_MS),
      },
    });

    const d = (await w.alan.get('/api/dashboard/approver')).body.data;
    expect(d.decisions.allTime).toEqual({ approved: 2, rejected: 1 });
    expect(d.decisions.last30Days).toEqual({ approved: 1, rejected: 1 });
    expect(d.decisions.recent).toHaveLength(3);
    expect(d.decisions.recent[0].decidedAt >= d.decisions.recent[1].decidedAt).toBe(true);
    expect(d.decisions.recent.map((e: { requisition: { title: string } }) => e.requisition.title)).not.toContain('Approved by Bea');
    expect(d.decisions.recent[0]).toMatchObject({ eventType: expect.stringMatching(/APPROVED|REJECTED/), requisition: { requisitionNumber: expect.stringMatching(/^REQ-/) } });

    const bea = (await w.bea.get('/api/dashboard/approver')).body.data;
    expect(bea.decisions.allTime).toEqual({ approved: 1, rejected: 0 });
  });

  it('reports approved-awaiting-order and open / overdue commitments across all requesters', async () => {
    await createApprovedReq(w.rita, w.alan, 'alan@example.com', { title: 'Approved only' });
    const o1 = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: 10, price: '10.00', expected: dayOffset(-2) });
    const o2 = await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { qty: 4, price: '25.00', expected: dayOffset(5) });
    await receiveQty(w.rita, o1, await firstLineId(w.rita, o1), 3); // 7 left = 70.00
    void o2;

    const d = (await w.alan.get('/api/dashboard/approver')).body.data;
    expect(d.pipeline.awaitingOrder).toEqual({ count: 1, amount: 4348.47 });
    expect(d.commitments.open).toEqual({ requisitions: 2, lines: 2, outstandingValue: 170 });
    expect(d.commitments.overdue).toEqual({ requisitions: 1, lines: 1, outstandingValue: 70 });
    expect(d.commitments.dueWithin7Days).toBe(1);
    // Bea sees the same org-wide commitments.
    expect((await w.bea.get('/api/dashboard/approver')).body.data.commitments.open.requisitions).toBe(2);
  });

  it('does not count archived requisitions in the pipeline', async () => {
    await createSubmitted(w.rita);
    await createSubmitted(w.sam);
    const row = await prisma.requisition.findFirstOrThrow({ where: { requesterId: w.ids.sam } });
    await prisma.requisition.update({ where: { id: row.id }, data: { archivedAt: new Date() } });
    const d = (await w.alan.get('/api/dashboard/approver')).body.data;
    expect(d.pipeline.total).toBe(1);
  });
});
