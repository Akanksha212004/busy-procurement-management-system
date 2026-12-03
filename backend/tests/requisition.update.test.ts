import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { createDraft, signIn, validPayload, type Client } from './helpers/requisition';

let rita: Client;
let sam: Client;
let alan: Client;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeRequester('sam@example.com');
  await makeApprover('alan@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  sam = await signIn('sam@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
});

describe('editing a DRAFT (PUT / PATCH /api/requisitions/:id)', () => {
  it('replaces the line items and recomputes every total on the server', async () => {
    const draft = await createDraft(rita);
    const res = await rita.put(`/api/requisitions/${draft.id}`).send(
      validPayload({
        title: 'Revised title',
        lineItems: [
          { itemName: 'Monitor', quantity: '2', unitPrice: '299.99' },
          { itemName: 'Cable', quantity: '1.5', unitPrice: '0.01' }, // 0.015 -> 0.02
          { itemName: 'Stand', quantity: 4, unitPrice: 0 },
        ],
      }),
    );
    expect(res.status).toBe(200);
    expect(res.body.data.title).toBe('Revised title');
    expect(res.body.data.lineItems.map((l: { lineNumber: number; lineTotal: number }) => [l.lineNumber, l.lineTotal])).toEqual([
      [1, 599.98],
      [2, 0.02],
      [3, 0],
    ]);
    expect(res.body.data.totalAmount).toBe(600);
    expect(res.body.data.status).toBe('DRAFT');

    const stored = await prisma.$queryRaw<Array<{ total_amount: string; lines: bigint }>>`
      SELECT r.total_amount::text AS total_amount, count(l.id) AS lines
      FROM requisitions r JOIN requisition_line_items l ON l.requisition_id = r.id GROUP BY r.id`;
    expect(stored[0]?.total_amount).toBe('600.00');
    expect(Number(stored[0]?.lines)).toBe(3);
  });

  it('PATCH changes only the supplied fields and keeps the lines and total', async () => {
    const draft = await createDraft(rita);
    const res = await rita.patch(`/api/requisitions/${draft.id}`).send({ priority: 'LOW', neededBy: null });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ priority: 'LOW', neededBy: null, totalAmount: 4348.47, lineItemCount: 2 });
    expect(res.body.data.title).toBe('Laptops for the design team');
  });

  it('updates vendorName (and can clear it) without touching other fields', async () => {
    const draft = await createDraft(rita, { vendorName: 'Old Vendor' });
    const changed = await rita.patch(`/api/requisitions/${draft.id}`).send({ vendorName: ' New Vendor Inc ' });
    expect(changed.status).toBe(200);
    expect(changed.body.data).toMatchObject({ vendorName: 'New Vendor Inc', totalAmount: 4348.47, lineItemCount: 2 });
    const cleared = await rita.put(`/api/requisitions/${draft.id}`).send({ vendorName: '' });
    expect(cleared.body.data.vendorName).toBe('');
    const tooLong = await rita.patch(`/api/requisitions/${draft.id}`).send({ vendorName: 'x'.repeat(151) });
    expect(tooLong.status).toBe(400);
    expect(Object.keys(tooLong.body.details)).toContain('vendorName');
  });

  it('keeps the id of a line item when the client sends it back', async () => {
    const draft = await createDraft(rita);
    const keep = draft.lineItems[1]!;
    const res = await rita.patch(`/api/requisitions/${draft.id}`).send({
      lineItems: [{ id: keep.id, itemName: 'Dock (updated)', quantity: 1, unitPrice: 100 }, { itemName: 'New line', quantity: 2, unitPrice: 5 }],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.lineItems[0]).toMatchObject({ id: keep.id, lineNumber: 1, itemName: 'Dock (updated)', lineTotal: 100 });
    expect(res.body.data.lineItems[1].id).not.toBe(draft.lineItems[0]!.id);
    expect(res.body.data.totalAmount).toBe(110);
  });

  it('can clear all line items (total goes to 0)', async () => {
    const draft = await createDraft(rita);
    const res = await rita.patch(`/api/requisitions/${draft.id}`).send({ lineItems: [] });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ totalAmount: 0, lineItemCount: 0 });
  });

  it('advances updatedAt', async () => {
    const draft = await createDraft(rita);
    const before = (await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } })).updatedAt;
    await new Promise((r) => setTimeout(r, 10));
    await rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Touch it' });
    const after = (await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } })).updatedAt;
    expect(after.getTime()).toBeGreaterThan(before.getTime());
  });

  it('applies the same validation as create, and rolls back on failure', async () => {
    const draft = await createDraft(rita);
    for (const body of [
      {},
      { title: 'x' },
      { status: 'SUBMITTED' },
      { totalAmount: 1 },
      { lineItems: [{ itemName: 'Bad', quantity: 0, unitPrice: 1 }] },
      { lineItems: [{ itemName: 'Bad', quantity: 1, unitPrice: '1.999' }] },
      { neededBy: '2000-01-01' },
    ]) {
      const res = await rita.patch(`/api/requisitions/${draft.id}`).send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
    const unchanged = await rita.get(`/api/requisitions/${draft.id}`);
    expect(unchanged.body.data).toMatchObject({ title: 'Laptops for the design team', totalAmount: 4348.47, lineItemCount: 2 });
  });

  it('rejects line item ids that belong to a different requisition (no cross-requisition tampering)', async () => {
    const mine = await createDraft(rita);
    const other = await createDraft(rita, { title: 'Another draft' });
    const res = await rita.patch(`/api/requisitions/${mine.id}`).send({
      lineItems: [{ id: other.lineItems[0]!.id, itemName: 'Stolen id', quantity: 1, unitPrice: 1 }],
    });
    expect(res.status).toBe(400);
    expect(res.body.details.lineItems).toBeTruthy();
    const otherAfter = await rita.get(`/api/requisitions/${other.id}`);
    expect(otherAfter.body.data.lineItems[0].id).toBe(other.lineItems[0]!.id);
  });

  it('rejects duplicate line ids in one request', async () => {
    const draft = await createDraft(rita);
    const id = draft.lineItems[0]!.id;
    const res = await rita.patch(`/api/requisitions/${draft.id}`).send({
      lineItems: [{ id, itemName: 'A', quantity: 1, unitPrice: 1 }, { id, itemName: 'B', quantity: 1, unitPrice: 1 }],
    });
    expect(res.status).toBe(400);
  });

  it('allows re-saving a draft whose existing needed-by date has since passed, but not choosing a new past date', async () => {
    const draft = await createDraft(rita);
    await prisma.requisition.update({ where: { id: draft.id }, data: { neededBy: new Date('2020-01-01T00:00:00Z') } });
    const resave = await rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Renamed', neededBy: '2020-01-01' });
    expect(resave.status).toBe(200);
    const newPast = await rita.patch(`/api/requisitions/${draft.id}`).send({ neededBy: '2020-01-02' });
    expect(newPast.status).toBe(400);
  });
});

describe('editing — authorization & state rules', () => {
  it("another requester cannot see, so cannot edit, someone else's draft (404)", async () => {
    const draft = await createDraft(rita);
    const res = await sam.patch(`/api/requisitions/${draft.id}`).send({ title: 'Hijacked title' });
    expect(res.status).toBe(404);
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } })).title).not.toBe('Hijacked title');
  });

  it('an approver who can SEE a submitted requisition still cannot edit it (403 NOT_REQUISITION_OWNER)', async () => {
    const draft = await createDraft(rita);
    await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    const res = await alan.patch(`/api/requisitions/${draft.id}`).send({ title: 'Approver edit' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_REQUISITION_OWNER');
  });

  it('cannot edit once submitted (409 REQUISITION_NOT_DRAFT)', async () => {
    const draft = await createDraft(rita);
    await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    const res = await rita.put(`/api/requisitions/${draft.id}`).send(validPayload());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_NOT_DRAFT');
  });

  it('cannot edit while archived (409 REQUISITION_ARCHIVED), can after restoring', async () => {
    const draft = await createDraft(rita);
    await rita.post(`/api/requisitions/${draft.id}/archive`).send();
    const blocked = await rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Edit while archived' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('REQUISITION_ARCHIVED');
    await rita.post(`/api/requisitions/${draft.id}/restore`).send();
    expect((await rita.patch(`/api/requisitions/${draft.id}`).send({ title: 'Edit after restore' })).status).toBe(200);
  });

  it('404 for an unknown id, 400 for a malformed id', async () => {
    expect((await rita.patch('/api/requisitions/11111111-1111-4111-8111-111111111111').send({ title: 'Anything' })).status).toBe(404);
    expect((await rita.patch('/api/requisitions/nope').send({ title: 'Anything' })).status).toBe(400);
  });
});
