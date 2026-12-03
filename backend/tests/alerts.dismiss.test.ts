import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createApp } from '../src/app';
import { browserClient, rawRequest } from './helpers/http';
import { buildWorld, firstLineId, receiveQty, type World } from './helpers/module5';
import { createAssigned, fullAuditEvents } from './helpers/approval';
import { createDraft } from './helpers/requisition';
import { dayOffset, noonUtc, orderedWithDates } from './helpers/module6';

const clock = vi.hoisted(() => ({ now: null as Date | null }));
vi.mock('../src/utils/clock', () => ({
  currentTime: () => clock.now ?? new Date(),
  currentDateUtc: () => (clock.now ?? new Date()).toISOString().slice(0, 10),
}));

let w: World;
const ALERTS = '/api/alerts/overdue-deliveries';
const dismiss = (c: World['alan'], id: string, body: Record<string, unknown> = {}) => c.post(`${ALERTS}/${id}/dismiss`).send(body);
const dismissals = (id: string) => prisma.requisitionAlertDismissal.findMany({ where: { requisitionId: id } });

beforeEach(async () => {
  clock.now = null;
  w = await buildWorld();
});

/** An ORDERED requisition whose expected date is already in the past (the clock is moved 5 days ahead). */
async function overdue(opts: Parameters<typeof orderedWithDates>[1] = {}) {
  const id = await orderedWithDates(w, { expected: dayOffset(1), ...opts });
  clock.now = noonUtc(dayOffset(5));
  return id;
}

describe('POST /api/alerts/overdue-deliveries/:id/dismiss — success', () => {
  it('lets an approver dismiss: returns the dismissed alert, stores the dismissal and writes one audit event', async () => {
    const id = await overdue();
    const res = await dismiss(w.bea, id, { comment: '  Supplier confirmed delivery on Monday  ' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      requisitionId: id,
      status: 'DISMISSED',
      dismissal: { dismissedBy: { id: w.ids.bea, name: 'Alan Approver', role: 'APPROVER' }, comment: 'Supplier confirmed delivery on Monday' },
    });

    const [row] = await dismissals(id);
    expect(row).toMatchObject({ dismissedById: w.ids.bea, dismisserRole: 'APPROVER', comment: 'Supplier confirmed delivery on Monday', dueDateRevision: expect.any(Number) });
    expect(row!.dueDate.toISOString().slice(0, 10)).toBe(dayOffset(1));

    const events = (await fullAuditEvents(id)).filter((e) => e.eventType === 'ALERT_DISMISSED');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorId: w.ids.bea, actorRole: 'APPROVER', previousStatus: 'ORDERED', newStatus: 'ORDERED', comment: 'Supplier confirmed delivery on Monday' });
    expect(events[0]!.details).toMatchObject({ alert: 'OVERDUE_DELIVERY', dueDate: dayOffset(1), dismissalId: row!.id });
  });

  it('works without a comment and takes the alert out of the active list for everybody', async () => {
    const id = await overdue();
    expect((await dismiss(w.alan, id)).status).toBe(200);
    for (const c of [w.alan, w.bea, w.rita]) {
      const page = (await c.get(ALERTS)).body.data;
      expect(page.items).toHaveLength(0);
      expect(page.summary).toEqual({ active: 0, dismissed: 1 });
    }
    expect((await fullAuditEvents(id)).find((e) => e.eventType === 'ALERT_DISMISSED')!.comment).toBeNull();
  });

  it('does not change the requisition itself (status, dates, quantities) — only the alert', async () => {
    const id = await overdue();
    const before = await prisma.requisition.findUniqueOrThrow({ where: { id }, include: { lineItems: true } });
    await dismiss(w.alan, id);
    const after = await prisma.requisition.findUniqueOrThrow({ where: { id }, include: { lineItems: true } });
    expect(after.status).toBe('ORDERED');
    expect(after.dueDateRevision).toBe(before.dueDateRevision);
    expect(after.expectedDeliveryDate).toEqual(before.expectedDeliveryDate);
    expect(after.lineItems.map((l) => l.receivedQuantity.toString())).toEqual(before.lineItems.map((l) => l.receivedQuantity.toString()));
  });
});

describe('dismissal — authorization (RBAC)', () => {
  it('403 FORBIDDEN for a requester (even the owner), before any validation, and nothing is written', async () => {
    const id = await overdue();
    for (const body of [{}, { bogus: true }]) {
      const res = await dismiss(w.rita, id, body);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    expect((await dismiss(w.sam, id)).status).toBe(403);
    expect(await dismissals(id)).toHaveLength(0);
    expect((await fullAuditEvents(id)).filter((e) => e.eventType === 'ALERT_DISMISSED')).toHaveLength(0);
  });

  it('401 without a session', async () => {
    const id = await overdue();
    const res = await browserClient(createApp()).post(`${ALERTS}/${id}/dismiss`).send({});
    expect(res.status).toBe(401);
    expect(await dismissals(id)).toHaveLength(0);
  });

  it('403 CSRF_REJECTED without the X-Requested-With header', async () => {
    const id = await overdue();
    const res = await w.alan.post(`${ALERTS}/${id}/dismiss`).unset('X-Requested-With').send({});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_REJECTED');
    expect(await dismissals(id)).toHaveLength(0);
  });

  it('403 SELF_DISMISSAL_FORBIDDEN when the approver owns the requisition (legacy approver-owned data)', async () => {
    // Seeded directly: the API never lets an approver raise a requisition. Alan owns it, Bea decided and ordered it.
    const row = await prisma.requisition.create({
      data: {
        title: 'Approver-owned order', requesterId: w.ids.alan, status: 'ORDERED', totalAmount: '100.00',
        submittedAt: new Date(), assignedApproverId: w.ids.bea, assignedAt: new Date(), decidedAt: new Date(), decidedById: w.ids.bea,
        orderedAt: new Date(), orderedById: w.ids.bea, expectedDeliveryDate: new Date(`${dayOffset(1)}T00:00:00.000Z`),
        lineItems: { create: [{ lineNumber: 1, itemName: 'Thing', quantity: '1', unitPrice: '100.00', lineTotal: '100.00' }] },
      },
    });
    clock.now = noonUtc(dayOffset(5));
    const res = await dismiss(w.alan, row.id);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SELF_DISMISSAL_FORBIDDEN');
    expect(await dismissals(row.id)).toHaveLength(0);
    // another approver may still dismiss it
    expect((await dismiss(w.bea, row.id)).status).toBe(200);
  });

  it('404 for a draft (approvers cannot see other people\'s drafts) and for an unknown id; 400 for a malformed id', async () => {
    const draft = await createDraft(w.rita);
    expect((await dismiss(w.alan, draft.id)).status).toBe(404);
    expect((await dismiss(w.alan, '11111111-1111-4111-8111-111111111111')).status).toBe(404);
    const bad = await dismiss(w.alan, 'not-a-uuid');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('dismissal — state rules', () => {
  it('409 ALERT_NOT_ACTIVE when nothing is overdue yet', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(5) });
    const res = await dismiss(w.alan, id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALERT_NOT_ACTIVE');
    expect(await dismissals(id)).toHaveLength(0);
  });

  it('409 ALERT_NOT_ACTIVE with no dates at all, for a due-today requisition, and for non-ordered requisitions', async () => {
    const noDates = await orderedWithDates(w, {});
    expect((await dismiss(w.alan, noDates)).body.code).toBe('ALERT_NOT_ACTIVE');

    const dueToday = await orderedWithDates(w, { expected: dayOffset(2) });
    clock.now = noonUtc(dayOffset(2));
    expect((await dismiss(w.alan, dueToday)).body.code).toBe('ALERT_NOT_ACTIVE');

    const submitted = await createAssigned(w.rita, 'alan@example.com');
    await prisma.requisition.update({ where: { id: submitted.id }, data: { neededBy: new Date(`${dayOffset(-3)}T00:00:00.000Z`) } });
    const res = await dismiss(w.alan, submitted.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALERT_NOT_ACTIVE');
  });

  it('409 ALERT_NOT_ACTIVE once the requisition is fully received', async () => {
    const id = await overdue();
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), 10);
    const res = await dismiss(w.alan, id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ALERT_NOT_ACTIVE');
    expect(await dismissals(id)).toHaveLength(0);
  });

  it('409 ALERT_ALREADY_DISMISSED on a second dismissal (by anyone), with no second row or event', async () => {
    const id = await overdue();
    expect((await dismiss(w.alan, id)).status).toBe(200);
    for (const c of [w.alan, w.bea]) {
      const res = await dismiss(c, id, { comment: 'again' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('ALERT_ALREADY_DISMISSED');
    }
    expect(await dismissals(id)).toHaveLength(1);
    expect((await fullAuditEvents(id)).filter((e) => e.eventType === 'ALERT_DISMISSED')).toHaveLength(1);
  });

  it('a partial delivery does not dismiss or re-arm the alert', async () => {
    const id = await overdue();
    await dismiss(w.alan, id);
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), 3);
    const page = (await w.alan.get(`${ALERTS}?status=all`)).body.data;
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ status: 'DISMISSED', openLines: 1 });
  });
});

describe('dismissal — request validation', () => {
  it.each([
    ['unknown field', { comment: 'ok', dismissedBy: 'someone' }],
    ['server-owned field', { dismissedAt: '2020-01-01T00:00:00Z' }],
    ['comment not text', { comment: 42 }],
    ['comment too long', { comment: 'x'.repeat(501) }],
  ])('400 VALIDATION_ERROR for %s, and nothing is written', async (_label, body) => {
    const id = await overdue();
    const res = await dismiss(w.alan, id, body);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(await dismissals(id)).toHaveLength(0);
  });

  it('treats a blank comment as no comment', async () => {
    const id = await overdue();
    expect((await dismiss(w.alan, id, { comment: '   ' })).status).toBe(200);
    expect((await dismissals(id))[0]!.comment).toBeNull();
  });

  it('accepts a 500-character comment', async () => {
    const id = await overdue();
    expect((await dismiss(w.alan, id, { comment: 'x'.repeat(500) })).status).toBe(200);
  });

  it('works for a plain unauthenticated supertest too: 401 not 500', async () => {
    const res = await rawRequest(createApp()).post(`${ALERTS}/x/dismiss`).set('X-Requested-With', 'XMLHttpRequest').send({});
    expect(res.status).toBe(401);
  });
});
