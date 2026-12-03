import { Prisma } from '../src/generated/prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { makeRequester, resetDatabase } from './helpers/db';

beforeEach(resetDatabase);

async function newRequisition(over: Partial<Prisma.RequisitionUncheckedCreateInput> = {}) {
  const user = await prisma.user.findFirst();
  const requesterId = user?.id ?? (await makeRequester()).id;
  return prisma.requisition.create({ data: { title: 'Valid title', requesterId, ...over } });
}

const line = (requisitionId: string, over: Partial<Prisma.RequisitionLineItemUncheckedCreateInput> = {}) => ({
  requisitionId,
  lineNumber: 1,
  itemName: 'Item',
  quantity: new Prisma.Decimal('2'),
  unitPrice: new Prisma.Decimal('1.50'),
  lineTotal: new Prisma.Decimal('3.00'),
  ...over,
});

describe('requisitions / line items constraints (migration SQL)', () => {
  it('applies defaults: DRAFT, MEDIUM, total 0, not archived, uuid id', async () => {
    const r = await newRequisition();
    expect(r).toMatchObject({ status: 'DRAFT', priority: 'MEDIUM', archivedAt: null, submittedAt: null, department: '', description: '' });
    expect(r.totalAmount.toFixed(2)).toBe('0.00');
    expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.number).toBe(1);
  });

  it('defaults vendor_name to an empty string and accepts a vendor name', async () => {
    const plain = await newRequisition();
    expect(plain.vendorName).toBe('');
    const withVendor = await newRequisition({ vendorName: 'Acme Supplies Ltd' });
    expect(withVendor.vendorName).toBe('Acme Supplies Ltd');
  });

  it('knows exactly the lifecycle statuses (PENDING_APPROVAL is gone)', async () => {
    const labels = await prisma.$queryRaw<Array<{ enumlabel: string }>>`
      SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
      WHERE t.typname = 'requisition_status' ORDER BY e.enumsortorder`;
    expect(labels.map((l) => l.enumlabel)).toEqual(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED']);
  });

  it('requires a non-blank line item name; description is optional and defaults to empty', async () => {
    const r = await newRequisition();
    await expect(prisma.requisitionLineItem.create({ data: line(r.id, { itemName: '   ' }) })).rejects.toThrow(/item_name_not_blank_chk|check constraint/i);
    const ok = await prisma.requisitionLineItem.create({ data: line(r.id) });
    expect(ok).toMatchObject({ itemName: 'Item', description: '' });
  });

  it('rejects a blank / too-short title', async () => {
    await expect(newRequisition({ title: '  a ' })).rejects.toThrow(/requisitions_title_not_blank_chk|check constraint/i);
  });

  it('rejects a negative total', async () => {
    await expect(newRequisition({ totalAmount: new Prisma.Decimal('-1') })).rejects.toThrow(/requisitions_total_amount_nonneg_chk|check constraint/i);
  });

  it('rejects a submitted state without submitted_at, or a draft with submitted_at, or a submitted zero total', async () => {
    await expect(newRequisition({ status: 'SUBMITTED', totalAmount: new Prisma.Decimal('5') })).rejects.toThrow(/requisitions_submitted_state_chk|check constraint/i);
    await expect(newRequisition({ status: 'DRAFT', submittedAt: new Date() })).rejects.toThrow(/requisitions_submitted_state_chk|check constraint/i);
    await expect(newRequisition({ status: 'SUBMITTED', submittedAt: new Date() })).rejects.toThrow(/requisitions_submitted_state_chk|check constraint/i);
    await expect(newRequisition({ status: 'SUBMITTED', submittedAt: new Date(), totalAmount: new Prisma.Decimal('5') })).resolves.toBeTruthy();
  });

  it('rejects zero/negative quantity, negative price and a wrong line total', async () => {
    const r = await newRequisition();
    await expect(prisma.requisitionLineItem.create({ data: line(r.id, { quantity: new Prisma.Decimal('0') }) })).rejects.toThrow(/quantity_positive_chk|check constraint/i);
    await expect(prisma.requisitionLineItem.create({ data: line(r.id, { unitPrice: new Prisma.Decimal('-1'), lineTotal: new Prisma.Decimal('-2') }) })).rejects.toThrow(/check constraint/i);
    await expect(prisma.requisitionLineItem.create({ data: line(r.id, { lineTotal: new Prisma.Decimal('3.01') }) })).rejects.toThrow(/line_total_chk|check constraint/i);
    await expect(prisma.requisitionLineItem.create({ data: line(r.id, { lineNumber: 0 }) })).rejects.toThrow(/line_number_chk|check constraint/i);
    await expect(prisma.requisitionLineItem.create({ data: line(r.id) })).resolves.toBeTruthy();
  });

  it('enforces unique line numbers per requisition', async () => {
    const r = await newRequisition();
    await prisma.requisitionLineItem.create({ data: line(r.id) });
    await expect(prisma.requisitionLineItem.create({ data: line(r.id) })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('stores quantity x price rounded half-up exactly (0.015 -> 0.02)', async () => {
    const r = await newRequisition();
    const created = await prisma.requisitionLineItem.create({
      data: line(r.id, { quantity: new Prisma.Decimal('1.5'), unitPrice: new Prisma.Decimal('0.01'), lineTotal: new Prisma.Decimal('0.02') }),
    });
    expect(created.lineTotal.toFixed(2)).toBe('0.02');
  });

  it('deletes line items with their requisition, but refuses to delete a user who has requisitions', async () => {
    const r = await newRequisition();
    await prisma.requisitionLineItem.create({ data: line(r.id) });
    await expect(prisma.user.delete({ where: { id: r.requesterId } })).rejects.toThrow();
    await prisma.requisition.delete({ where: { id: r.id } });
    expect(await prisma.requisitionLineItem.count()).toBe(0);
  });

  it('has RLS enabled (no policies) on both new tables, like users', async () => {
    const rls = await prisma.$queryRaw<Array<{ relname: string; relrowsecurity: boolean }>>`
      SELECT relname, relrowsecurity FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relname IN ('requisitions', 'requisition_line_items')`;
    expect(rls).toHaveLength(2);
    expect(rls.every((row) => row.relrowsecurity)).toBe(true);
    const policies = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*) AS count FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('requisitions', 'requisition_line_items')`;
    expect(Number(policies[0]?.count)).toBe(0);
  });
});
