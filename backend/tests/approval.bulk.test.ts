import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { auditEvents, createAssigned, createSubmitted, idOf, singleLine } from './helpers/approval';
import { createDraft, signIn, type Client } from './helpers/requisition';

let rita: Client;
let alan: Client;
let bella: Client;

const bulk = (c: Client, body: Record<string, unknown>) => c.post('/api/requisitions/bulk-approve').send(body);
const statusOf = async (id: string) => (await prisma.requisition.findUniqueOrThrow({ where: { id } })).status;
const decisionEvents = (id: string) => prisma.requisitionAuditEvent.count({ where: { requisitionId: id, eventType: { in: ['APPROVED', 'REJECTED'] } } });

type Item = { id: string; success: boolean; requisition?: { status: string }; error?: { code: string; status: number } };

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com');
  await makeApprover('bella@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
  alan = await signIn('alan@example.com', APPROVER_PASSWORD);
  bella = await signIn('bella@example.com', APPROVER_PASSWORD);
});

describe('POST /api/requisitions/bulk-approve — all succeed', () => {
  it('approves every requisition and returns one success entry per id, in request order', async () => {
    const reqs = [await createAssigned(rita, 'alan@example.com'), await createAssigned(rita, 'alan@example.com'), await createAssigned(rita, 'alan@example.com')];
    const ids = [reqs[2]!.id, reqs[0]!.id, reqs[1]!.id]; // deliberately not creation order
    const res = await bulk(alan, { ids, comment: ' Batch approved ' });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('3 of 3 requisitions approved.');
    expect(res.body.data).toMatchObject({ total: 3, succeeded: 3, failed: 0 });
    expect(res.body.data.results.map((r: Item) => r.id)).toEqual(ids);
    for (const r of res.body.data.results as Item[]) {
      expect(r.success).toBe(true);
      expect(r.requisition?.status).toBe('APPROVED');
      expect(r.error).toBeUndefined();
    }
    for (const id of ids) {
      expect(await statusOf(id)).toBe('APPROVED');
      const last = (await auditEvents(id)).at(-1)!;
      expect(last).toMatchObject({ eventType: 'APPROVED', comment: 'Batch approved', actorName: 'Alan Approver' });
    }
  });
});

describe('POST /api/requisitions/bulk-approve — partial failures', () => {
  it('reports each failure with its own code and never misreports the other items', async () => {
    const ok1 = await createAssigned(rita, 'alan@example.com');
    const ok2 = await createAssigned(rita, 'alan@example.com');
    const notMine = await createAssigned(rita, 'bella@example.com');
    const unassigned = await createSubmitted(rita);
    const already = await createAssigned(rita, 'alan@example.com');
    await alan.post(`/api/requisitions/${already.id}/approve`).send({});
    const draft = await createDraft(rita);
    const missing = '11111111-1111-4111-8111-111111111111';
    const tooBig = await createAssigned(rita, 'alan@example.com', singleLine('20000.00', 'Big one'));
    // Lower the limit AFTER assignment so ok1 / ok2 (4348.47) still fit but tooBig (20000.00) does not.
    await prisma.user.update({ where: { email: 'alan@example.com' }, data: { approvalLimit: '5000.00' } });

    const ids = [ok1.id, notMine.id, unassigned.id, already.id, draft.id, missing, tooBig.id, ok2.id];
    const res = await bulk(alan, { ids });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ total: 8, succeeded: 2, failed: 6 });
    expect(res.body.message).toBe('2 of 8 requisitions approved.');

    const byId = new Map((res.body.data.results as Item[]).map((r) => [r.id, r]));
    expect((res.body.data.results as Item[]).map((r) => r.id)).toEqual(ids); // order and count preserved
    expect(byId.get(ok1.id)).toMatchObject({ success: true, requisition: { status: 'APPROVED' } });
    expect(byId.get(ok2.id)).toMatchObject({ success: true, requisition: { status: 'APPROVED' } });
    const expectedErrors: Array<[string, string, number]> = [
      [notMine.id, 'NOT_ASSIGNED_APPROVER', 403],
      [unassigned.id, 'NOT_ASSIGNED_APPROVER', 403],
      [already.id, 'REQUISITION_NOT_SUBMITTED', 409],
      [draft.id, 'REQUISITION_NOT_FOUND', 404],
      [missing, 'REQUISITION_NOT_FOUND', 404],
      [tooBig.id, 'APPROVAL_LIMIT_EXCEEDED', 403],
    ];
    for (const [id, code, status] of expectedErrors) {
      expect(byId.get(id)).toMatchObject({ success: false, error: { code, status } });
      expect(byId.get(id)!.requisition).toBeUndefined();
    }

    // The database agrees with the response, item by item.
    expect(await statusOf(ok1.id)).toBe('APPROVED');
    expect(await statusOf(ok2.id)).toBe('APPROVED');
    expect(await statusOf(notMine.id)).toBe('SUBMITTED');
    expect(await statusOf(unassigned.id)).toBe('SUBMITTED');
    expect(await statusOf(already.id)).toBe('APPROVED'); // approved earlier, not by this batch
    expect(await statusOf(draft.id)).toBe('DRAFT');
    expect(await statusOf(tooBig.id)).toBe('SUBMITTED');
    // Exactly one decision event per successful item and none for failures (already: just its earlier one).
    for (const id of [ok1.id, ok2.id, already.id]) expect(await decisionEvents(id)).toBe(1);
    for (const id of [notMine.id, unassigned.id, draft.id, tooBig.id]) expect(await decisionEvents(id)).toBe(0);
  });

  it('a failure in the middle does not roll back earlier successes or block later ones', async () => {
    const first = await createAssigned(rita, 'alan@example.com');
    const bad = await createAssigned(rita, 'bella@example.com');
    const last = await createAssigned(rita, 'alan@example.com');
    const res = await bulk(alan, { ids: [first.id, bad.id, last.id] });
    expect((res.body.data.results as Item[]).map((r) => r.success)).toEqual([true, false, true]);
    expect(await statusOf(first.id)).toBe('APPROVED');
    expect(await statusOf(last.id)).toBe('APPROVED');
  });

  it('reports an UNEXPECTED database failure as a failed item (INTERNAL_ERROR), rolls that item back, and still processes the rest', async () => {
    const ok1 = await createAssigned(rita, 'alan@example.com');
    const boom = await createAssigned(rita, 'alan@example.com');
    const ok2 = await createAssigned(rita, 'alan@example.com');
    // Make the audit insert fail for ONE requisition only, after its status update already ran inside the transaction.
    await prisma.$executeRawUnsafe(`
      CREATE FUNCTION test_boom() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.requisition_id = '${boom.id}'::uuid AND NEW.event_type = 'APPROVED' THEN RAISE EXCEPTION 'simulated failure'; END IF;
        RETURN NEW;
      END; $$`);
    await prisma.$executeRawUnsafe('CREATE TRIGGER test_boom_trg BEFORE INSERT ON requisition_audit_events FOR EACH ROW EXECUTE FUNCTION test_boom()');
    try {
      const res = await bulk(alan, { ids: [ok1.id, boom.id, ok2.id] });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ total: 3, succeeded: 2, failed: 1 });
      const results = res.body.data.results as Item[];
      expect(results[0]).toMatchObject({ id: ok1.id, success: true });
      expect(results[1]).toMatchObject({ id: boom.id, success: false, error: { code: 'INTERNAL_ERROR', status: 500 } });
      expect(JSON.stringify(results[1])).not.toMatch(/simulated failure/); // internals are not leaked
      expect(results[2]).toMatchObject({ id: ok2.id, success: true });
      // The failed item was rolled back completely: still SUBMITTED, no decision data, no decision event.
      const row = await prisma.requisition.findUniqueOrThrow({ where: { id: boom.id } });
      expect(row).toMatchObject({ status: 'SUBMITTED', decidedAt: null, decidedById: null, decisionComment: null });
      expect(await decisionEvents(boom.id)).toBe(0);
      expect(await statusOf(ok1.id)).toBe('APPROVED');
      expect(await statusOf(ok2.id)).toBe('APPROVED');
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER IF EXISTS test_boom_trg ON requisition_audit_events');
      await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS test_boom()');
    }
  });

  it('is safe to repeat: a second identical request fails every item with 409 and writes nothing new', async () => {
    const ids = [(await createAssigned(rita, 'alan@example.com')).id, (await createAssigned(rita, 'alan@example.com')).id];
    expect((await bulk(alan, { ids })).body.data.succeeded).toBe(2);
    const again = await bulk(alan, { ids });
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ total: 2, succeeded: 0, failed: 2 });
    for (const r of again.body.data.results as Item[]) expect(r.error?.code).toBe('REQUISITION_NOT_SUBMITTED');
    for (const id of ids) expect(await decisionEvents(id)).toBe(1);
  });

  it('only approves requisitions assigned to the caller when two approvers share a batch of ids', async () => {
    const a = await createAssigned(rita, 'alan@example.com');
    const b = await createAssigned(rita, 'bella@example.com');
    const res = await bulk(bella, { ids: [a.id, b.id] });
    expect((res.body.data.results as Item[]).map((r) => [r.success, r.error?.code])).toEqual([
      [false, 'NOT_ASSIGNED_APPROVER'],
      [true, undefined],
    ]);
  });
});

describe('POST /api/requisitions/bulk-approve — request validation and authorization', () => {
  it('403 FORBIDDEN for a requester, and nothing is approved', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const res = await bulk(rita, { ids: [req.id] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(await statusOf(req.id)).toBe('SUBMITTED');
  });

  it('400 for empty, missing, non-array, malformed, duplicate (also case-insensitive) and too many ids', async () => {
    const req = await createAssigned(rita, 'alan@example.com');
    const many = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    for (const body of [{}, { ids: [] }, { ids: 'x' }, { ids: ['nope'] }, { ids: [req.id, req.id] }, { ids: [req.id, req.id.toUpperCase()] }, { ids: many }, { ids: [req.id], comment: 'x'.repeat(1001) }]) {
      const res = await bulk(alan, body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
    }
    expect(await statusOf(req.id)).toBe('SUBMITTED');
  });

  it('accepts exactly 50 ids and reports 50 results', async () => {
    const ids = Array.from({ length: 50 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const res = await bulk(alan, { ids });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ total: 50, succeeded: 0, failed: 50 });
    expect(res.body.data.results).toHaveLength(50);
  });

  it('does not collide with the :id routes', async () => {
    expect((await alan.get('/api/requisitions/bulk-approve')).status).toBe(400); // GET /:id with a non-uuid id, as before
    expect(await idOf('alan@example.com')).toBeTruthy();
  });
});
