import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { auditEvents } from './helpers/approval';
import { createOrderedReq, linesOf, receive } from './helpers/receiving';
import { signIn, type Client } from './helpers/requisition';

/**
 * Genuinely parallel HTTP requests (separate sessions, one connection pool) against the same
 * requisition. The row lock + guarded UPDATE + CHECK constraint must make over-receiving impossible and
 * leave the stored totals, the receiving ledger and the status consistent with what each caller was told.
 */
let rita: Client;
let rita2: Client; // a second browser session of the same requester
let alan: Client;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  rita2 = await signIn('rita@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
});

async function ordered(quantity: string | number, extraLines: Array<Record<string, unknown>> = []) {
  const id = await createOrderedReq(rita, alan, 'alan@example.com', {
    lineItems: [{ itemName: 'Widget', quantity, unitPrice: '3.00' }, ...extraLines],
  });
  return { id, lines: await linesOf(rita, id) };
}

async function ledgerTotal(lineItemId: string): Promise<string> {
  const sum = await prisma.requisitionReceiptLine.aggregate({ where: { lineItemId }, _sum: { quantity: true } });
  return (sum._sum.quantity ?? 0).toString();
}

describe('concurrent receiving', () => {
  it('eight simultaneous requests of 1 unit against 3 ordered: exactly 3 succeed, 5 are 409, never over-received', async () => {
    const { id, lines } = await ordered(3);
    const line = lines[0]!;
    const clients = [rita, rita2, alan, rita, rita2, rita, rita2, rita];
    // alan placed the order, so he is allowed to receive as well.
    const results = await Promise.all(clients.map((c) => receive(c, id, [{ lineItemId: line.id, quantity: 1 }])));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    const failed = results.filter((r) => r.status !== 201);
    expect(failed).toHaveLength(5);
    // Losers see either "exceeds outstanding" (line fully received by someone else) or, once the
    // requisition has completed, "already received". Both are 409; nothing else is acceptable.
    expect(failed.every((r) => r.status === 409 && ['RECEIVED_QUANTITY_EXCEEDS_ORDERED', 'REQUISITION_ALREADY_RECEIVED'].includes(r.body.code))).toBe(true);

    const stored = await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } });
    expect(stored.receivedQuantity.toString()).toBe('3');
    expect(await ledgerTotal(line.id)).toBe('3');
    expect(await prisma.requisitionReceipt.count({ where: { requisitionId: id } })).toBe(3);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('RECEIVED');
    expect((await auditEvents(id)).filter((e) => e.eventType === 'RECEIVED')).toHaveLength(1);
  });

  it('two simultaneous deliveries that each fit alone but not together: exactly one wins', async () => {
    for (let round = 0; round < 5; round++) {
      const { id, lines } = await ordered(5);
      const line = lines[0]!;
      const [a, b] = await Promise.all([
        receive(rita, id, [{ lineItemId: line.id, quantity: 3 }]),
        receive(rita2, id, [{ lineItemId: line.id, quantity: 3 }]),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      const loser = a.status === 409 ? a : b;
      expect(loser.body.code).toBe('RECEIVED_QUANTITY_EXCEEDS_ORDERED');
      expect(loser.body.details['items.0.quantity'][0]).toMatch(/Only 2 each/);
      expect((await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } })).receivedQuantity.toString()).toBe('3');
      expect(await ledgerTotal(line.id)).toBe('3');
      expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('ORDERED');
    }
  });

  it('simultaneous partial deliveries that exactly fill the line all succeed and complete the requisition once', async () => {
    const { id, lines } = await ordered(10);
    const line = lines[0]!;
    const quantities = [1, 2, 3, 4]; // sums to exactly 10
    const results = await Promise.all(quantities.map((q, i) => receive(i % 2 ? rita2 : rita, id, [{ lineItemId: line.id, quantity: q }])));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(await ledgerTotal(line.id)).toBe('10');
    expect((await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } })).receivedQuantity.toString()).toBe('10');
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('RECEIVED');
    // Exactly one response observed the completion.
    expect(results.filter((r) => r.body.data.requisition.status === 'RECEIVED')).toHaveLength(1);
    expect((await auditEvents(id)).filter((e) => e.eventType === 'RECEIVED')).toHaveLength(1);
  });

  it('concurrent deliveries across different lines stay independent and complete the requisition only when both are full', async () => {
    const { id, lines } = await ordered(4, [{ itemName: 'Gadget', quantity: 4, unitPrice: '5.00' }]);
    const [widget, gadget] = [lines[0]!, lines[1]!];
    const calls = [
      ...[1, 1, 1, 1].map((q) => receive(rita, id, [{ lineItemId: widget.id, quantity: q }])),
      ...[2, 2].map((q) => receive(rita2, id, [{ lineItemId: gadget.id, quantity: q }])),
    ];
    const results = await Promise.all(calls);
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await ledgerTotal(widget.id)).toBe('4');
    expect(await ledgerTotal(gadget.id)).toBe('4');
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('RECEIVED');
  });

  it('multi-line deliveries racing each other never leave half a delivery behind', async () => {
    const { id, lines } = await ordered(3, [{ itemName: 'Gadget', quantity: 3, unitPrice: '5.00' }]);
    const [widget, gadget] = [lines[0]!, lines[1]!];
    // Opposite line order in each request: a naive per-line lock order would deadlock here.
    const [a, b] = await Promise.all([
      receive(rita, id, [{ lineItemId: widget.id, quantity: 2 }, { lineItemId: gadget.id, quantity: 2 }]),
      receive(rita2, id, [{ lineItemId: gadget.id, quantity: 2 }, { lineItemId: widget.id, quantity: 2 }]),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    // The loser rolled back completely: both lines advanced by exactly one winning delivery.
    expect(await ledgerTotal(widget.id)).toBe('2');
    expect(await ledgerTotal(gadget.id)).toBe('2');
    expect((await linesOf(rita, id)).map((l) => l.receivedQuantity)).toEqual([2, 2]);
    expect(await prisma.requisitionReceipt.count({ where: { requisitionId: id } })).toBe(1);
  });

  it('the same idempotencyKey sent concurrently is recorded once', async () => {
    const { id, lines } = await ordered(10);
    const line = lines[0]!;
    const results = await Promise.all(
      [rita, rita2, rita, rita2, rita].map((c) => receive(c, id, [{ lineItemId: line.id, quantity: 2 }], { idempotencyKey: 'double-click-key-1' })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409 && r.body.code === 'DUPLICATE_RECEIPT')).toHaveLength(4);
    expect(await ledgerTotal(line.id)).toBe('2');
    expect(await prisma.requisitionReceipt.count({ where: { requisitionId: id } })).toBe(1);
  });

  it('receiving racing the final delivery: totals, receipts and status always agree', async () => {
    for (let round = 0; round < 4; round++) {
      const { id, lines } = await ordered(2);
      const line = lines[0]!;
      const results = await Promise.all([1, 1, 1].map((q, i) => receive(i === 1 ? rita2 : rita, id, [{ lineItemId: line.id, quantity: q }])));
      expect(results.filter((r) => r.status === 201)).toHaveLength(2);
      expect(results.filter((r) => r.status === 409)).toHaveLength(1);
      const row = await prisma.requisitionLineItem.findUniqueOrThrow({ where: { id: line.id } });
      expect(row.receivedQuantity.toString()).toBe(await ledgerTotal(line.id));
      expect((await prisma.requisition.findUniqueOrThrow({ where: { id } })).status).toBe('RECEIVED');
    }
  });
});
