import { beforeEach, describe, expect, it } from 'vitest';
import { Prisma } from '../src/generated/prisma/client';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { createApprovedReq, createOrderedReq, linesOf } from './helpers/receiving';
import { idOf } from './helpers/approval';
import { signIn, type Client } from './helpers/requisition';

/** The database enforces the receiving rules by itself, whatever the application does. */
let rita: Client;
let alan: Client;
let alanId: string;
let ritaId: string;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  alanId = await idOf('alan@example.com');
  ritaId = await idOf('rita@example.com');
});

const receiptData = (requisitionId: string) => ({ requisitionId, receivedById: ritaId, receiverName: 'Rita Requester', receiverRole: 'REQUESTER' as const, receivedAt: new Date() });

describe('Module 4 database constraints', () => {
  it('a line item can never hold more received quantity than ordered, or a negative one', async () => {
    const id = await createOrderedReq(rita, alan, 'alan@example.com', { lineItems: [{ itemName: 'Pen', quantity: 5, unitPrice: '1.00' }] });
    const [line] = await linesOf(rita, id);
    await expect(prisma.requisitionLineItem.update({ where: { id: line!.id }, data: { receivedQuantity: new Prisma.Decimal('5.001') } })).rejects.toThrow(/received_quantity_chk|check constraint/i);
    await expect(prisma.requisitionLineItem.update({ where: { id: line!.id }, data: { receivedQuantity: new Prisma.Decimal('-1') } })).rejects.toThrow(/received_quantity_chk|check constraint/i);
    await prisma.requisitionLineItem.update({ where: { id: line!.id }, data: { receivedQuantity: new Prisma.Decimal('5') } });
  });

  it('receipt line quantities must be positive', async () => {
    const id = await createOrderedReq(rita, alan, 'alan@example.com');
    const [line] = await linesOf(rita, id);
    const receipt = await prisma.requisitionReceipt.create({ data: receiptData(id) });
    for (const q of ['0', '-1']) {
      await expect(
        prisma.requisitionReceiptLine.create({ data: { receiptId: receipt.id, requisitionId: id, lineItemId: line!.id, quantity: new Prisma.Decimal(q) } }),
      ).rejects.toThrow(/quantity_positive_chk|check constraint/i);
    }
  });

  it('a delivery can only be recorded against an ORDERED requisition', async () => {
    const approved = await createApprovedReq(rita, alan, 'alan@example.com');
    await expect(prisma.requisitionReceipt.create({ data: receiptData(approved) })).rejects.toThrow(/only be recorded against an ORDERED requisition/);
  });

  it("a receipt line's line item must belong to the receipt's requisition (composite foreign key)", async () => {
    const a = await createOrderedReq(rita, alan, 'alan@example.com');
    const b = await createOrderedReq(rita, alan, 'alan@example.com');
    const [lineOfB] = await linesOf(rita, b);
    const receiptA = await prisma.requisitionReceipt.create({ data: receiptData(a) });
    await expect(
      prisma.requisitionReceiptLine.create({ data: { receiptId: receiptA.id, requisitionId: a, lineItemId: lineOfB!.id, quantity: new Prisma.Decimal('1') } }),
    ).rejects.toThrow(/foreign key/i);
  });

  it('the same line cannot appear twice in one receipt, and blank comments / keys are refused', async () => {
    const id = await createOrderedReq(rita, alan, 'alan@example.com');
    const [line] = await linesOf(rita, id);
    const receipt = await prisma.requisitionReceipt.create({ data: receiptData(id) });
    const data = { receiptId: receipt.id, requisitionId: id, lineItemId: line!.id, quantity: new Prisma.Decimal('1') };
    await prisma.requisitionReceiptLine.create({ data });
    await expect(prisma.requisitionReceiptLine.create({ data })).rejects.toThrow(/Unique constraint|unique/i);
    await expect(prisma.requisitionReceipt.create({ data: { ...receiptData(id), comment: '   ' } })).rejects.toThrow(/comment_not_blank_chk|check constraint/i);
    await expect(prisma.requisitionReceipt.create({ data: { ...receiptData(id), idempotencyKey: '  ' } })).rejects.toThrow(/idempotency_key_not_blank_chk|check constraint/i);
  });

  it('receiving history cannot be removed by deleting the requisition, the user or the line item', async () => {
    const id = await createOrderedReq(rita, alan, 'alan@example.com');
    const [line] = await linesOf(rita, id);
    const receipt = await prisma.requisitionReceipt.create({ data: receiptData(id) });
    await prisma.requisitionReceiptLine.create({ data: { receiptId: receipt.id, requisitionId: id, lineItemId: line!.id, quantity: new Prisma.Decimal('1') } });
    await expect(prisma.requisition.delete({ where: { id } })).rejects.toThrow();
    await expect(prisma.user.delete({ where: { id: ritaId } })).rejects.toThrow();
    await expect(prisma.requisitionLineItem.delete({ where: { id: line!.id } })).rejects.toThrow();
  });

  it('order metadata and statuses stay consistent: ORDERED needs who/when, others must not carry it', async () => {
    const approved = await createApprovedReq(rita, alan, 'alan@example.com');
    await expect(prisma.requisition.update({ where: { id: approved }, data: { status: 'ORDERED' } })).rejects.toThrow(/requisitions_order_state_chk/);
    await expect(prisma.requisition.update({ where: { id: approved }, data: { orderedAt: new Date(), orderedById: alanId } })).rejects.toThrow(/requisitions_order_state_chk/);
    await expect(prisma.requisition.update({ where: { id: approved }, data: { orderNotes: 'early' } })).rejects.toThrow(/requisitions_order_state_chk/);
    await expect(prisma.requisition.update({ where: { id: approved }, data: { status: 'RECEIVED', orderedAt: new Date(), orderedById: alanId } })).rejects.toThrow(/requisitions_received_state_chk/);
    await expect(prisma.requisition.update({ where: { id: approved }, data: { receivedAt: new Date() } })).rejects.toThrow(/requisitions_received_state_chk/);
  });

  it('audit events accept only the legal ORDERED / RECEIVED transitions', async () => {
    const id = await createOrderedReq(rita, alan, 'alan@example.com');
    const base = { requisitionId: id, actorId: alanId, actorName: 'Alan Approver', actorRole: 'APPROVER' as const };
    await expect(prisma.requisitionAuditEvent.create({ data: { ...base, eventType: 'ORDERED', previousStatus: 'SUBMITTED', newStatus: 'ORDERED' } })).rejects.toThrow(/transition_chk/);
    await expect(prisma.requisitionAuditEvent.create({ data: { ...base, eventType: 'RECEIVED', previousStatus: 'APPROVED', newStatus: 'RECEIVED' } })).rejects.toThrow(/transition_chk/);
    await prisma.requisitionAuditEvent.create({ data: { ...base, eventType: 'RECEIVED', previousStatus: 'ORDERED', newStatus: 'RECEIVED' } });
  });
});
