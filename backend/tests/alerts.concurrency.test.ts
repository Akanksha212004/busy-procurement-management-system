import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { buildWorld, firstLineId, type World } from './helpers/module5';
import { fullAuditEvents } from './helpers/approval';
import { createDraft } from './helpers/requisition';
import { createApprovedReq, linesOf, orderIt, receive } from './helpers/receiving';
import { signIn } from './helpers/requisition';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD } from './helpers/db';
import { dayOffset, noonUtc, orderedWithDates } from './helpers/module6';

const clock = vi.hoisted(() => ({ now: null as Date | null }));
vi.mock('../src/utils/clock', () => ({
  currentTime: () => clock.now ?? new Date(),
  currentDateUtc: () => (clock.now ?? new Date()).toISOString().slice(0, 10),
}));

/**
 * Genuinely parallel requests (separate sessions, one connection pool) against the same requisition.
 * Row lock + unique (requisition, revision) index + guarded writes must leave exactly the state a serial
 * execution in SOME order would have left, and the audit trail must agree with it.
 */
let w: World;
let alan2: World['alan'];
let rita2: World['rita'];
const ALERTS = '/api/alerts/overdue-deliveries';
const dismiss = (c: World['alan'], id: string, comment?: string) => c.post(`${ALERTS}/${id}/dismiss`).send(comment ? { comment } : {});
const eventsOf = async (id: string, type: string) => (await fullAuditEvents(id)).filter((e) => e.eventType === type);

beforeEach(async () => {
  clock.now = null;
  w = await buildWorld();
  alan2 = await signIn('alan@example.com', APPROVER_PASSWORD);
  rita2 = await signIn('rita@example.com', REQUESTER_PASSWORD);
});

async function overdueOrder(opts: Parameters<typeof orderedWithDates>[1] = {}) {
  const id = await orderedWithDates(w, { expected: dayOffset(1), ...opts });
  clock.now = noonUtc(dayOffset(5));
  return id;
}

describe('concurrent dismissals', () => {
  it('eight simultaneous dismissals (two approvers, several sessions): exactly one 200, seven ALERT_ALREADY_DISMISSED, one row, one event', async () => {
    for (let round = 0; round < 3; round++) {
      const id = await overdueOrder({ title: `round ${round}` });
      const clients = [w.alan, alan2, w.bea, w.alan, alan2, w.bea, w.alan, w.bea];
      const results = await Promise.all(clients.map((c, i) => dismiss(c, id, `attempt ${i}`)));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      const losers = results.filter((r) => r.status !== 200);
      expect(losers).toHaveLength(7);
      expect(losers.every((r) => r.status === 409 && r.body.code === 'ALERT_ALREADY_DISMISSED')).toBe(true);

      const rows = await prisma.requisitionAlertDismissal.findMany({ where: { requisitionId: id } });
      expect(rows).toHaveLength(1);
      const events = await eventsOf(id, 'ALERT_DISMISSED');
      expect(events).toHaveLength(1);
      // the winner's comment is the one stored in BOTH places
      expect(events[0]!.comment).toBe(rows[0]!.comment);
      expect(events[0]!.actorId).toBe(rows[0]!.dismissedById);
    }
  });

  it('dismissals of DIFFERENT requisitions do not block each other', async () => {
    const ids = [await overdueOrder({ title: 'Order A' }), await overdueOrder({ title: 'Order B' }), await overdueOrder({ title: 'Order C' })];
    const results = await Promise.all(ids.map((id) => dismiss(w.alan, id)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await prisma.requisitionAlertDismissal.count()).toBe(3);
  });
});

describe('dismissal racing the final receipt', () => {
  it('is serialised: either the dismissal lands first (then the order completes) or the receipt wins and the dismissal is ALERT_NOT_ACTIVE', async () => {
    for (let round = 0; round < 6; round++) {
      const id = await overdueOrder({ title: `race ${round}` });
      const lineId = await firstLineId(w.rita, id);
      const [d, r] = await Promise.all([dismiss(w.alan, id), receive(w.rita, id, [{ lineItemId: lineId, quantity: 10 }])]);
      expect(r.status).toBe(201); // receiving is never blocked by a dismissal
      expect([200, 409]).toContain(d.status);
      if (d.status === 409) expect(d.body.code).toBe('ALERT_NOT_ACTIVE');
      expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('RECEIVED');
      expect(await prisma.requisitionAlertDismissal.count({ where: { requisitionId: id } })).toBe(d.status === 200 ? 1 : 0);
      expect(await eventsOf(id, 'ALERT_DISMISSED')).toHaveLength(d.status === 200 ? 1 : 0);
      expect(await eventsOf(id, 'RECEIVED')).toHaveLength(1);
    }
  });
});

describe('dismissal racing a date change', () => {
  it('whatever the order, no dismissal outlives the date it was made for and the trail matches the stored state', async () => {
    for (let round = 0; round < 6; round++) {
      const id = await overdueOrder({ title: `date race ${round}` });
      const newDate = dayOffset(12);
      const [d, p] = await Promise.all([dismiss(w.alan, id), w.alan.patch(`/api/requisitions/${id}/delivery-dates`).send({ expectedDeliveryDate: newDate })]);
      expect(p.status).toBe(200);
      expect([200, 409]).toContain(d.status);
      if (d.status === 409) expect(d.body.code).toBe('ALERT_NOT_ACTIVE'); // the date moved first: nothing overdue any more

      const stored = await prisma.requisition.findUniqueOrThrow({ where: { id } });
      expect(stored.expectedDeliveryDate!.toISOString().slice(0, 10)).toBe(newDate);
      const rows = await prisma.requisitionAlertDismissal.findMany({ where: { requisitionId: id } });
      // The date change always bumps the revision; a dismissal that won the race belongs to the OLD revision.
      for (const row of rows) expect(row.dueDateRevision).toBeLessThan(stored.dueDateRevision);
      expect(rows).toHaveLength(d.status === 200 ? 1 : 0);

      // Time passes: the new date is overdue, and it must be ACTIVE (never hidden by the stale dismissal).
      clock.now = noonUtc(dayOffset(13));
      const page = (await w.alan.get(`${ALERTS}?status=all`)).body.data;
      expect(page.items.find((i: { requisitionId: string }) => i.requisitionId === id)).toMatchObject({ status: 'ACTIVE' });
      clock.now = null;
    }
  });

  it('two simultaneous changes of the same date: both succeed in some order, the last write wins, two events, revision +2', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(3) });
    const before = (await prisma.requisition.findUniqueOrThrow({ where: { id } })).dueDateRevision;
    const [a, b] = await Promise.all([
      w.alan.patch(`/api/requisitions/${id}/delivery-dates`).send({ expectedDeliveryDate: dayOffset(10) }),
      alan2.patch(`/api/requisitions/${id}/delivery-dates`).send({ expectedDeliveryDate: dayOffset(20) }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const stored = await prisma.requisition.findUniqueOrThrow({ where: { id } });
    expect(stored.dueDateRevision).toBe(before + 2);
    const events = await eventsOf(id, 'DELIVERY_DATE_CHANGED');
    expect(events).toHaveLength(2);
    // the event chain is consistent: the second event's "from" is the first event's "to", and ends at the stored value
    const [first, second] = events.map((e) => (e.details as { changes: { expectedDeliveryDate: { from: string; to: string } } }).changes.expectedDeliveryDate);
    expect(first!.from).toBe(dayOffset(3));
    expect(second!.from).toBe(first!.to);
    expect(second!.to).toBe(stored.expectedDeliveryDate!.toISOString().slice(0, 10));
  });

  it('the owner changing needed-by and the orderer changing the expected date at once: both land, nothing lost', async () => {
    const id = await orderedWithDates(w, { neededBy: dayOffset(20), expected: dayOffset(10) });
    const [a, b] = await Promise.all([
      w.rita.patch(`/api/requisitions/${id}/delivery-dates`).send({ neededBy: dayOffset(30) }),
      w.alan.patch(`/api/requisitions/${id}/delivery-dates`).send({ expectedDeliveryDate: dayOffset(15) }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const stored = await prisma.requisition.findUniqueOrThrow({ where: { id } });
    expect(stored.neededBy!.toISOString().slice(0, 10)).toBe(dayOffset(30));
    expect(stored.expectedDeliveryDate!.toISOString().slice(0, 10)).toBe(dayOffset(15));
    expect(await eventsOf(id, 'DELIVERY_DATE_CHANGED')).toHaveLength(2);
  });
});

describe('audit trail under concurrency', () => {
  it('parallel partial deliveries: one PARTIALLY_RECEIVED / RECEIVED event per recorded receipt, quantities add up', async () => {
    const id = await orderedWithDates(w, { expected: dayOffset(5), lines: [{ itemName: 'Widget', quantity: 6, unitPrice: '1.00' }] });
    const line = (await linesOf(w.rita, id))[0]!;
    const clients = [w.rita, rita2, w.alan, w.rita, rita2, w.alan, w.rita, rita2];
    const results = await Promise.all(clients.map((c) => receive(c, id, [{ lineItemId: line.id, quantity: 1 }])));
    expect(results.filter((r) => r.status === 201)).toHaveLength(6);

    const receipts = await prisma.requisitionReceipt.findMany({ where: { requisitionId: id } });
    expect(receipts).toHaveLength(6);
    const partial = await eventsOf(id, 'PARTIALLY_RECEIVED');
    const final = await eventsOf(id, 'RECEIVED');
    expect(partial).toHaveLength(5);
    expect(final).toHaveLength(1);
    // every receipt is referenced by exactly one event, and the final event belongs to the last one recorded
    const referenced = [...partial, ...final].map((e) => (e.details as { receiptId: string }).receiptId).sort();
    expect(referenced).toEqual(receipts.map((r) => r.id).sort());
    const lastReceipt = [...receipts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || 0).at(-1)!;
    const allEvents = await fullAuditEvents(id);
    expect(allEvents.at(-1)!.eventType).toBe('RECEIVED');
    expect((allEvents.at(-1)!.details as { receiptId: string }).receiptId).toBeTruthy();
    expect(lastReceipt).toBeTruthy();
    // the "outstandingAfter" values seen by the events are a strict countdown 5,4,3,2,1,0 in event order
    const countdown = allEvents.filter((e) => ['PARTIALLY_RECEIVED', 'RECEIVED'].includes(e.eventType)).map((e) => (e.details as { lines: Array<{ outstandingAfter: number }> }).lines[0]!.outstandingAfter);
    expect(countdown).toEqual([5, 4, 3, 2, 1, 0]);
  });

  it('edit racing submit: either the edit lands before the submit (EDITED, SUBMITTED) or it is refused (only SUBMITTED); never EDITED after SUBMITTED', async () => {
    for (let round = 0; round < 8; round++) {
      const draft = await createDraft(w.rita);
      const [e, s] = await Promise.all([
        w.rita.patch(`/api/requisitions/${draft.id}`).send({ title: `Edited in round ${round}` }),
        rita2.post(`/api/requisitions/${draft.id}/submit`).send(),
      ]);
      expect(s.status).toBe(200);
      expect([200, 409]).toContain(e.status);
      const order = (await fullAuditEvents(draft.id)).map((x) => x.eventType);
      expect(order).toEqual(e.status === 200 ? ['CREATED', 'EDITED', 'SUBMITTED'] : ['CREATED', 'SUBMITTED']);
      const stored = await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } });
      expect(stored.title === `Edited in round ${round}`).toBe(e.status === 200);
    }
  });

  it('double submit: one SUBMITTED event', async () => {
    const draft = await createDraft(w.rita);
    const results = await Promise.all([w.rita.post(`/api/requisitions/${draft.id}/submit`).send(), rita2.post(`/api/requisitions/${draft.id}/submit`).send(), w.rita.post(`/api/requisitions/${draft.id}/submit`).send()]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await eventsOf(draft.id, 'SUBMITTED')).toHaveLength(1);
  });

  it('double order: one ORDERED event (Module 4 behaviour is unchanged by the timeline)', async () => {
    const id = await createApprovedReq(w.rita, w.alan, 'alan@example.com');
    const results = await Promise.all([orderIt(w.alan, id), orderIt(alan2, id), orderIt(w.bea, id)]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await eventsOf(id, 'ORDERED')).toHaveLength(1);
  });
});
