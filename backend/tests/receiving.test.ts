import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { auditEvents, createAssigned, createSubmitted, idOf } from './helpers/approval';
import { createApprovedReq, createOrderedReq, linesOf, receive, receivingHistory } from './helpers/receiving';
import { createDraft, signIn, type Client } from './helpers/requisition';
import { browserClient } from './helpers/http';
import { createApp } from '../src/app';

let rita: Client;
let rob: Client; // another requester
let alan: Client; // approver who orders
let bella: Client; // another approver

/** Laptop 3 x 1299.99 and USB-C dock 3 x 149.50 (the standard payload): two independent lines. */
const twoLines = async () => {
  const id = await createOrderedReq(rita, alan, 'alan@example.com');
  const [laptop, dock] = await linesOf(rita, id);
  return { id, laptop: laptop!, dock: dock! };
};
const oneLine = async (quantity: string | number = 10) => {
  const id = await createOrderedReq(rita, alan, 'alan@example.com', { lineItems: [{ itemName: 'Cable', quantity, unitPrice: '2.00' }] });
  const [line] = await linesOf(rita, id);
  return { id, line: line! };
};
const statusOf = async (id: string) => (await prisma.requisition.findUniqueOrThrow({ where: { id } })).status;
const orderedAtOf = async (id: string) => (await prisma.requisition.findUniqueOrThrow({ where: { id } })).orderedAt!;
const receiptCount = (id: string) => prisma.requisitionReceipt.count({ where: { requisitionId: id } });

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeRequester('rob@example.com');
  await makeApprover('alan@example.com');
  await makeApprover('bella@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  rob = await signIn('rob@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  bella = await signIn('bella@example.com', APPROVER_PASSWORD);
});

describe('successful receiving', () => {
  it('full receipt of every line: records the delivery and flips the requisition to RECEIVED automatically', async () => {
    const { id, laptop, dock } = await twoLines();
    // The goods arrived just after the order was placed (a received date may not precede the order).
    const arrived = new Date((await orderedAtOf(id)).getTime() + 1000).toISOString();
    const res = await receive(
      rita,
      id,
      [
        { lineItemId: laptop.id, quantity: 3, comment: 'All boxed' },
        { lineItemId: dock.id, quantity: '3' },
      ],
      { comment: 'Courier delivery', receivedAt: arrived },
    );
    expect(res.status).toBe(201);
    const { receipt, requisition } = res.body.data;
    expect(requisition.status).toBe('RECEIVED');
    expect(requisition.receivedAt).not.toBeNull();
    expect(requisition.lineItems.map((l: { receivedQuantity: number; outstandingQuantity: number }) => [l.receivedQuantity, l.outstandingQuantity])).toEqual([[3, 0], [3, 0]]);
    expect(receipt.receivedBy).toMatchObject({ name: 'Rita Requester', role: 'REQUESTER' });
    expect(receipt.comment).toBe('Courier delivery');
    expect(receipt.receivedAt).toBe(arrived);
    expect(receipt.lines.map((l: { lineItem: { itemName: string }; quantity: number; comment: string | null }) => [l.lineItem.itemName, l.quantity, l.comment])).toEqual([
      ['Laptop 14 inch', 3, 'All boxed'],
      ['USB-C dock', 3, null],
    ]);
    expect(await statusOf(id)).toBe('RECEIVED');
    const events = await auditEvents(id);
    expect(events.at(-1)).toMatchObject({ eventType: 'RECEIVED', previousStatus: 'ORDERED', newStatus: 'RECEIVED', actorName: 'Rita Requester' });
  });

  it('the approver who placed the order can record receiving too', async () => {
    const { id, line } = await oneLine(4);
    const res = await receive(alan, id, [{ lineItemId: line.id, quantity: 4 }]);
    expect(res.status).toBe(201);
    expect(res.body.data.receipt.receivedBy).toMatchObject({ name: 'Alan Approver', role: 'APPROVER' });
    expect(res.body.data.requisition.status).toBe('RECEIVED');
  });
});

describe('partial receiving across multiple deliveries', () => {
  it('stays ORDERED until the last outstanding unit arrives, tracking exact running totals', async () => {
    const { id, line } = await oneLine(10);
    const steps: Array<[number, number, number, string]> = [
      // quantity received now, total received, outstanding, requisition status afterwards
      [4, 4, 6, 'ORDERED'],
      [3, 7, 3, 'ORDERED'],
      [2, 9, 1, 'ORDERED'],
      [1, 10, 0, 'RECEIVED'],
    ];
    for (const [qty, total, outstanding, status] of steps) {
      const res = await receive(rita, id, [{ lineItemId: line.id, quantity: qty }]);
      expect(res.status).toBe(201);
      const l = res.body.data.requisition.lineItems[0];
      expect([l.receivedQuantity, l.outstandingQuantity, res.body.data.requisition.status]).toEqual([total, outstanding, status]);
      expect(await statusOf(id)).toBe(status);
    }
    expect(await receiptCount(id)).toBe(4);
  });

  it('is exact with fractional quantities (no floating point drift)', async () => {
    const { id, line } = await oneLine('2.5');
    for (const q of ['0.1', '0.2', '1.1']) expect((await receive(rita, id, [{ lineItemId: line.id, quantity: q }])).status).toBe(201);
    expect(await statusOf(id)).toBe('ORDERED');
    const stored = await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } });
    expect(stored.receivedQuantity.toString()).toBe('1.4');
    const last = await receive(rita, id, [{ lineItemId: line.id, quantity: '1.1' }]);
    expect(last.status).toBe(201);
    expect(last.body.data.requisition.status).toBe('RECEIVED');
  });

  it('once fully received, further receiving is rejected with 409 REQUISITION_ALREADY_RECEIVED and writes nothing', async () => {
    const { id, line } = await oneLine(2);
    await receive(rita, id, [{ lineItemId: line.id, quantity: 2 }]);
    const res = await receive(rita, id, [{ lineItemId: line.id, quantity: 1 }]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_ALREADY_RECEIVED');
    expect(await receiptCount(id)).toBe(1);
  });
});

describe('multiple line items with independent progress', () => {
  it('each line tracks its own total; the requisition completes only when every line is complete', async () => {
    const { id, laptop, dock } = await twoLines();

    // Laptops fully received, docks untouched: still ORDERED.
    let res = await receive(rita, id, [{ lineItemId: laptop.id, quantity: 3 }]);
    expect(res.body.data.requisition.status).toBe('ORDERED');
    let lines = res.body.data.requisition.lineItems;
    expect([lines[0].receivedQuantity, lines[1].receivedQuantity]).toEqual([3, 0]);

    // The fully received line cannot take more, while the other line is unaffected.
    const over = await receive(rita, id, [{ lineItemId: laptop.id, quantity: 1 }]);
    expect(over.status).toBe(409);
    expect(over.body.details['items.0.quantity'][0]).toMatch(/already been fully received/);

    // Docks partially received: still ORDERED.
    res = await receive(rita, id, [{ lineItemId: dock.id, quantity: 1 }]);
    expect(res.body.data.requisition.status).toBe('ORDERED');
    lines = res.body.data.requisition.lineItems;
    expect([lines[0].outstandingQuantity, lines[1].outstandingQuantity]).toEqual([0, 2]);
    expect(await statusOf(id)).toBe('ORDERED');

    // Remaining docks: now every line is complete.
    res = await receive(rita, id, [{ lineItemId: dock.id, quantity: 2 }]);
    expect(res.body.data.requisition.status).toBe('RECEIVED');
    expect(await statusOf(id)).toBe('RECEIVED');
  });

  it('a delivery covering several lines is recorded as one receipt with one line per item', async () => {
    const { id, laptop, dock } = await twoLines();
    const res = await receive(rita, id, [
      { lineItemId: dock.id, quantity: 1 },
      { lineItemId: laptop.id, quantity: 2 },
    ]);
    expect(res.status).toBe(201);
    expect(await receiptCount(id)).toBe(1);
    expect(await prisma.requisitionReceiptLine.count({ where: { requisitionId: id } })).toBe(2);
    // Lines come back in requisition line order regardless of the order they were sent in.
    expect(res.body.data.receipt.lines.map((l: { lineItem: { lineNumber: number } }) => l.lineItem.lineNumber)).toEqual([1, 2]);
    expect(res.body.data.requisition.status).toBe('ORDERED');
  });
});

describe('quantity validation', () => {
  it.each([[0], ['0'], ['0.000'], [-1], ['-2.5']])('rejects quantity %s with 400 and records nothing', async (quantity) => {
    const { id, line } = await oneLine(5);
    const res = await receive(rita, id, [{ lineItemId: line.id, quantity }]);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details['items.0.quantity']).toBeDefined();
    expect(await receiptCount(id)).toBe(0);
    expect((await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } })).receivedQuantity.toString()).toBe('0');
  });

  it.each([['abc'], [null], [undefined], ['1e3'], ['1.2345']])('rejects non-numeric / malformed quantity %s', async (quantity) => {
    const { id, line } = await oneLine(5);
    const res = await receive(rita, id, [{ lineItemId: line.id, quantity }]);
    expect(res.status).toBe(400);
    expect(await receiptCount(id)).toBe(0);
  });

  it('rejects a quantity above what was ordered (single delivery)', async () => {
    const { id, line } = await oneLine(5);
    const res = await receive(rita, id, [{ lineItemId: line.id, quantity: 5.001 }]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RECEIVED_QUANTITY_EXCEEDS_ORDERED');
    expect(res.body.details['items.0.quantity'][0]).toMatch(/Only 5 each .* outstanding/);
    expect(await receiptCount(id)).toBe(0);
  });

  it('rejects a quantity above what is still outstanding after earlier deliveries', async () => {
    const { id, line } = await oneLine(5);
    expect((await receive(rita, id, [{ lineItemId: line.id, quantity: 3 }])).status).toBe(201);
    const res = await receive(rita, id, [{ lineItemId: line.id, quantity: 2.5 }]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RECEIVED_QUANTITY_EXCEEDS_ORDERED');
    expect(res.body.details['items.0.quantity'][0]).toMatch(/Only 2 each/);
    expect((await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } })).receivedQuantity.toString()).toBe('3');
  });

  it('accepts exactly the outstanding quantity (boundary)', async () => {
    const { id, line } = await oneLine(5);
    await receive(rita, id, [{ lineItemId: line.id, quantity: 3 }]);
    expect((await receive(rita, id, [{ lineItemId: line.id, quantity: 2 }])).status).toBe(201);
  });

  it('is all-or-nothing: one invalid line in a delivery rolls back the valid ones', async () => {
    const { id, laptop, dock } = await twoLines();
    const res = await receive(rita, id, [
      { lineItemId: laptop.id, quantity: 2 },
      { lineItemId: dock.id, quantity: 99 },
    ]);
    expect(res.status).toBe(409);
    expect(Object.keys(res.body.details)).toEqual(['items.1.quantity']);
    expect(await receiptCount(id)).toBe(0);
    expect((await linesOf(rita, id)).map((l) => l.receivedQuantity)).toEqual([0, 0]);
  });

  it('rejects an empty delivery, a duplicate line in one delivery, and unknown / foreign line items', async () => {
    const { id, line } = await oneLine(5);
    expect((await receive(rita, id, [])).status).toBe(400);
    const dup = await receive(rita, id, [
      { lineItemId: line.id, quantity: 1 },
      { lineItemId: line.id, quantity: 1 },
    ]);
    expect(dup.status).toBe(400);
    const unknown = await receive(rita, id, [{ lineItemId: '00000000-0000-4000-8000-000000000000', quantity: 1 }]);
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('INVALID_LINE_ITEM');

    // A line item that exists, but on a DIFFERENT requisition.
    const other = await oneLine(5);
    const foreign = await receive(rita, id, [{ lineItemId: other.line.id, quantity: 1 }]);
    expect(foreign.status).toBe(400);
    expect(foreign.body.code).toBe('INVALID_LINE_ITEM');
    expect(await receiptCount(id)).toBe(0);
    expect(await receiptCount(other.id)).toBe(0);
  });

  it('rejects server-owned / unknown fields and bad dates', async () => {
    const { id, line } = await oneLine(5);
    const item = { lineItemId: line.id, quantity: 1 };
    expect((await receive(rita, id, [item], { receivedBy: 'someone-else' })).status).toBe(400);
    expect((await receive(rita, id, [{ ...item, receivedQuantity: 9 }])).status).toBe(400);
    expect((await receive(rita, id, [item], { receivedAt: 'yesterday' })).status).toBe(400);
    const future = await receive(rita, id, [item], { receivedAt: new Date(Date.now() + 86_400_000).toISOString() });
    expect(future.status).toBe(400);
    expect(future.body.details.receivedAt).toBeDefined();
    const beforeOrder = await receive(rita, id, [item], { receivedAt: '2020-01-01T00:00:00Z' });
    expect(beforeOrder.status).toBe(400);
    expect(beforeOrder.body.details.receivedAt[0]).toMatch(/before the order date/);
    expect((await receive(rita, id, [{ ...item, comment: 'x'.repeat(501) }])).status).toBe(400);
    expect((await receive(rita, id, [item], { comment: 'x'.repeat(1001) })).status).toBe(400);
    expect(await receiptCount(id)).toBe(0);
  });
});

describe('status rules', () => {
  it('receiving cannot begin before the requisition is ORDERED (409 REQUISITION_NOT_ORDERED)', async () => {
    // DRAFT
    const draft = await createDraft(rita);
    const onDraft = await receive(rita, draft.id, [{ lineItemId: draft.lineItems[0]!.id, quantity: 1 }]);
    expect(onDraft.status).toBe(409);
    expect(onDraft.body.code).toBe('REQUISITION_NOT_ORDERED');

    // SUBMITTED, and APPROVED-but-not-ordered
    const submitted = await createSubmitted(rita);
    const [subLine] = await linesOf(rita, submitted.id);
    expect((await receive(rita, submitted.id, [{ lineItemId: subLine!.id, quantity: 1 }])).body.code).toBe('REQUISITION_NOT_ORDERED');

    const approvedId = await createApprovedReq(rita, alan, 'alan@example.com');
    const [apLine] = await linesOf(rita, approvedId);
    const onApproved = await receive(rita, approvedId, [{ lineItemId: apLine!.id, quantity: 1 }]);
    expect(onApproved.status).toBe(409);
    expect(onApproved.body.code).toBe('REQUISITION_NOT_ORDERED');

    // Nothing was written anywhere, and the approver who has not ordered it is not authorized at all.
    expect(await prisma.requisitionReceipt.count()).toBe(0);
    expect((await receive(alan, approvedId, [{ lineItemId: apLine!.id, quantity: 1 }])).status).toBe(403);
  });

  it('rejects receiving on a REJECTED requisition', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    await alan.post(`/api/requisitions/${req.id}/reject`).send({ reason: 'Not needed' });
    const [line] = await linesOf(rita, req.id);
    const res = await receive(rita, req.id, [{ lineItemId: line!.id, quantity: 1 }]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_NOT_ORDERED');
  });

  it('an ordered requisition can no longer be edited, submitted or archived through the old endpoints', async () => {
    const { id } = await oneLine(5);
    expect((await rita.patch(`/api/requisitions/${id}`).send({ title: 'Changed after order' })).status).toBe(409);
    expect((await rita.post(`/api/requisitions/${id}/archive`).send()).status).toBe(409);
    expect((await rita.post(`/api/requisitions/${id}/submit`).send()).status).toBe(409);
  });
});

describe('duplicate receiving operations', () => {
  it('an idempotencyKey replay is rejected with 409 DUPLICATE_RECEIPT and records nothing new', async () => {
    const { id, line } = await oneLine(10);
    const body = { idempotencyKey: 'delivery-note-0001' };
    expect((await receive(rita, id, [{ lineItemId: line.id, quantity: 2 }], body)).status).toBe(201);
    const replay = await receive(rita, id, [{ lineItemId: line.id, quantity: 2 }], body);
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe('DUPLICATE_RECEIPT');
    expect(await receiptCount(id)).toBe(1);
    expect((await linesOf(rita, id))[0]!.receivedQuantity).toBe(2);
    // A different key is a genuinely new delivery.
    expect((await receive(rita, id, [{ lineItemId: line.id, quantity: 2 }], { idempotencyKey: 'delivery-note-0002' })).status).toBe(201);
    // The same key on a DIFFERENT requisition is fine (keys are scoped per requisition).
    const other = await oneLine(10);
    expect((await receive(rita, other.id, [{ lineItemId: other.line.id, quantity: 1 }], body)).status).toBe(201);
  });

  it('rejects a too-short idempotencyKey', async () => {
    const { id, line } = await oneLine(10);
    expect((await receive(rita, id, [{ lineItemId: line.id, quantity: 1 }], { idempotencyKey: 'abc' })).status).toBe(400);
  });
});

describe('authorization', () => {
  it('unauthenticated callers get 401 on receive and on history', async () => {
    const { id, line } = await oneLine(5);
    const anon = browserClient(createApp());
    expect((await receive(anon, id, [{ lineItemId: line.id, quantity: 1 }])).status).toBe(401);
    expect((await receivingHistory(anon, id)).status).toBe(401);
    expect(await receiptCount(id)).toBe(0);
  });

  it("a requester who does not own the requisition gets 404 (it does not exist for them) on receive and history", async () => {
    const { id, line } = await oneLine(5);
    const res = await receive(rob, id, [{ lineItemId: line.id, quantity: 1 }]);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('REQUISITION_NOT_FOUND');
    expect((await receivingHistory(rob, id)).status).toBe(404);
    expect(await receiptCount(id)).toBe(0);
  });

  it('an approver who did NOT place the order gets 403 NOT_AUTHORIZED_TO_RECEIVE and nothing is recorded', async () => {
    const { id, line } = await oneLine(5);
    const res = await receive(bella, id, [{ lineItemId: line.id, quantity: 1 }]);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_AUTHORIZED_TO_RECEIVE');
    expect(await receiptCount(id)).toBe(0);
    expect((await linesOf(rita, id))[0]!.receivedQuantity).toBe(0);
  });

  it('the receiver is always the caller: the body cannot name someone else', async () => {
    const { id, line } = await oneLine(5);
    const res = await receive(rita, id, [{ lineItemId: line.id, quantity: 1 }], { receivedById: await idOf('alan@example.com') });
    expect(res.status).toBe(400);
  });

  it('invalid ids: unknown requisition 404, malformed id 400', async () => {
    const { line } = await oneLine(5);
    expect((await receive(rita, '00000000-0000-4000-8000-000000000000', [{ lineItemId: line.id, quantity: 1 }])).status).toBe(404);
    expect((await receive(rita, 'nope', [{ lineItemId: line.id, quantity: 1 }])).status).toBe(400);
  });
});

describe('GET /api/requisitions/:id/receiving-history', () => {
  it('returns every delivery with line item, quantity, receiver, timestamps and comments, oldest first', async () => {
    const { id, laptop, dock } = await twoLines();
    const ordered = (await orderedAtOf(id)).getTime();
    const day1 = new Date(ordered + 1000).toISOString();
    const day2 = new Date(ordered + 2000).toISOString();
    await receive(rita, id, [{ lineItemId: laptop.id, quantity: 1, comment: 'one laptop damaged box' }], { receivedAt: day1, comment: 'First truck' });
    await receive(alan, id, [{ lineItemId: laptop.id, quantity: 1 }, { lineItemId: dock.id, quantity: 3 }], { receivedAt: day2 });

    for (const viewer of [rita, alan, bella]) {
      // Owner, the orderer, and any other approver (approvers can see all submitted-or-later requisitions).
      const res = await receivingHistory(viewer, id);
      expect(res.status).toBe(200);
      const { items, progress, requisitionStatus } = res.body.data;
      expect(requisitionStatus).toBe('ORDERED');
      expect(items).toHaveLength(2);
      expect(items[0]).toMatchObject({ receivedAt: day1, comment: 'First truck', receivedBy: { name: 'Rita Requester', role: 'REQUESTER' } });
      expect(items[0].lines).toEqual([
        expect.objectContaining({ quantity: 1, comment: 'one laptop damaged box', lineItem: expect.objectContaining({ lineNumber: 1, itemName: 'Laptop 14 inch', unit: 'each' }) }),
      ]);
      expect(items[0].recordedAt).toEqual(expect.any(String));
      expect(items[1]).toMatchObject({ receivedAt: day2, comment: null, receivedBy: { name: 'Alan Approver', role: 'APPROVER' } });
      expect(items[1].lines.map((l: { lineItem: { itemName: string }; quantity: number }) => [l.lineItem.itemName, l.quantity])).toEqual([['Laptop 14 inch', 1], ['USB-C dock', 3]]);
      expect(progress.isFullyReceived).toBe(false);
      expect(progress.lines.map((l: { status: string; receivedQuantity: number; outstandingQuantity: number; orderedQuantity: number }) => [l.orderedQuantity, l.receivedQuantity, l.outstandingQuantity, l.status])).toEqual([
        [3, 2, 1, 'PARTIALLY_RECEIVED'],
        [3, 3, 0, 'FULLY_RECEIVED'],
      ]);
    }
  });

  it('is empty (with NOT_RECEIVED progress) before anything arrives, and for unordered requisitions', async () => {
    const { id } = await oneLine(5);
    const res = await receivingHistory(rita, id);
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([]);
    expect(res.body.data.progress.lines[0]).toMatchObject({ receivedQuantity: 0, outstandingQuantity: 5, status: 'NOT_RECEIVED' });
    const draft = await createDraft(rita);
    expect((await receivingHistory(rita, draft.id)).body.data.items).toEqual([]);
  });

  it('keeps every record after completion, and marks progress complete', async () => {
    const { id, line } = await oneLine(3);
    for (let i = 0; i < 3; i++) await receive(rita, id, [{ lineItemId: line.id, quantity: 1 }]);
    const res = await receivingHistory(rita, id);
    expect(res.body.data.requisitionStatus).toBe('RECEIVED');
    expect(res.body.data.items).toHaveLength(3);
    expect(res.body.data.progress.isFullyReceived).toBe(true);
  });

  it('persists history permanently: earlier records are never overwritten by later deliveries, and rows are immutable in the database', async () => {
    const { id, line } = await oneLine(10);
    const first = await receive(rita, id, [{ lineItemId: line.id, quantity: 4, comment: 'first' }], { comment: 'delivery one' });
    const second = await receive(rita, id, [{ lineItemId: line.id, quantity: 6, comment: 'second' }], { comment: 'delivery two' });
    const firstId = first.body.data.receipt.id;
    expect(second.body.data.receipt.id).not.toBe(firstId);

    const stored = await prisma.requisitionReceipt.findUniqueOrThrow({ where: { id: firstId }, include: { lines: true } });
    expect(stored.comment).toBe('delivery one');
    expect(stored.lines).toHaveLength(1);
    expect(stored.lines[0]!.quantity.toString()).toBe('4');
    expect(stored.lines[0]!.comment).toBe('first');

    // The ledger and the running total agree.
    const sum = await prisma.requisitionReceiptLine.aggregate({ where: { lineItemId: line.id }, _sum: { quantity: true } });
    expect(sum._sum.quantity!.toString()).toBe('10');
    expect((await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } })).receivedQuantity.toString()).toBe('10');

    // Even direct database access cannot rewrite or remove history.
    await expect(prisma.requisitionReceipt.update({ where: { id: firstId }, data: { comment: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(prisma.requisitionReceipt.delete({ where: { id: firstId } })).rejects.toThrow(/append-only/);
    await expect(prisma.requisitionReceiptLine.updateMany({ where: { receiptId: firstId }, data: { comment: 'tampered' } })).rejects.toThrow(/append-only/);
    await expect(prisma.requisitionReceiptLine.deleteMany({ where: { receiptId: firstId } })).rejects.toThrow(/append-only/);

    const history = await receivingHistory(rita, id);
    expect(history.body.data.items.map((r: { comment: string }) => r.comment)).toEqual(['delivery one', 'delivery two']);
  });

  it('404 for an unknown requisition id', async () => {
    expect((await receivingHistory(rita, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});
