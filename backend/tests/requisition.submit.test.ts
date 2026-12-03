import { Client as PgClient } from 'pg';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { rawRequest } from './helpers/http';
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

describe('POST /api/requisitions/:id/submit', () => {
  it('moves a valid DRAFT to SUBMITTED and stamps submittedAt', async () => {
    const draft = await createDraft(rita);
    const res = await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'SUBMITTED', totalAmount: 4348.47, lineItemCount: 2, isArchived: false });
    expect(Date.parse(res.body.data.submittedAt)).not.toBeNaN();
    expect(res.body.message).toMatch(/submitted/i);
  });

  it('recomputes the total from the stored lines instead of trusting the stored value', async () => {
    const draft = await createDraft(rita);
    await prisma.$executeRaw`UPDATE requisitions SET total_amount = 1.00 WHERE id = ${draft.id}::uuid`;
    const res = await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(res.status).toBe(200);
    expect(res.body.data.totalAmount).toBe(4348.47);
  });

  it('is not repeatable (409 REQUISITION_NOT_DRAFT)', async () => {
    const draft = await createDraft(rita);
    await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    const again = await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('REQUISITION_NOT_DRAFT');
  });

  it('refuses a requisition with no line items (400 REQUISITION_NOT_SUBMITTABLE)', async () => {
    const draft = await createDraft(rita, { lineItems: [] });
    const res = await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('REQUISITION_NOT_SUBMITTABLE');
    expect(res.body.details.lineItems).toBeTruthy();
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe('DRAFT');
  });

  it('refuses a zero total', async () => {
    const draft = await createDraft(rita, { lineItems: [{ itemName: 'Freebie', quantity: 5, unitPrice: 0 }] });
    const res = await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('REQUISITION_NOT_SUBMITTABLE');
    expect(res.body.details.totalAmount).toBeTruthy();
  });

  it('refuses when the needed-by date has passed since the draft was saved', async () => {
    const draft = await createDraft(rita);
    await prisma.requisition.update({ where: { id: draft.id }, data: { neededBy: new Date('2020-01-01T00:00:00Z') } });
    const res = await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(res.status).toBe(400);
    expect(res.body.details.neededBy).toBeTruthy();
  });

  it('refuses an archived draft until it is restored', async () => {
    const draft = await createDraft(rita);
    await rita.post(`/api/requisitions/${draft.id}/archive`).send();
    const res = await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_ARCHIVED');
    await rita.post(`/api/requisitions/${draft.id}/restore`).send();
    expect((await rita.post(`/api/requisitions/${draft.id}/submit`).send()).status).toBe(200);
  });

  it("only the owner can submit: others get 404, an approver gets 404 on a draft and 403 on a submitted one", async () => {
    const draft = await createDraft(rita);
    expect((await sam.post(`/api/requisitions/${draft.id}/submit`).send()).status).toBe(404);
    expect((await alan.post(`/api/requisitions/${draft.id}/submit`).send()).status).toBe(404);
    await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    const res = await alan.post(`/api/requisitions/${draft.id}/submit`).send();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_REQUISITION_OWNER');
  });

  it('requires authentication, CSRF header and a valid id', async () => {
    const draft = await createDraft(rita);
    const anon = await rawRequest(createApp()).post(`/api/requisitions/${draft.id}/submit`).set('X-Requested-With', 'XMLHttpRequest');
    expect(anon.status).toBe(401);
    const noCsrf = await rawRequest(createApp()).post(`/api/requisitions/${draft.id}/submit`);
    expect(noCsrf.status).toBe(403);
    expect((await rita.post('/api/requisitions/nope/submit').send()).status).toBe(400);
    expect((await rita.post('/api/requisitions/11111111-1111-4111-8111-111111111111/submit').send()).status).toBe(404);
  });
});

describe('concurrency (row locking)', () => {
  /**
   * Deterministic proof that the service takes a row lock: a second connection holds
   * `FOR UPDATE` on the row and changes it, while a submit request is in flight. The request
   * must (a) wait for the lock and (b) then act on the state committed by the other session.
   */
  it('a submit waits for a concurrent writer and then sees the state it committed', async () => {
    const draft = await createDraft(rita);
    const other = new PgClient({ connectionString: process.env.TEST_DATABASE_URL });
    await other.connect();
    try {
      await other.query('BEGIN');
      await other.query('SELECT id FROM requisitions WHERE id = $1 FOR UPDATE', [draft.id]);

      let finished = false;
      const inFlight = rita.post(`/api/requisitions/${draft.id}/submit`).send().then((res) => {
        finished = true;
        return res;
      });
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(finished).toBe(false); // blocked on the row lock, not racing ahead

      await other.query(`UPDATE requisitions SET needed_by = DATE '2020-01-01' WHERE id = $1`, [draft.id]);
      await other.query('COMMIT');

      const res = await inFlight;
      expect(res.status).toBe(400); // it re-read the committed (now past) needed-by date
      expect(res.body.details.neededBy).toBeTruthy();
    } finally {
      await other.end();
    }
  });

  it('two simultaneous submits never both succeed', async () => {
    const draft = await createDraft(rita);
    const results = await Promise.all([
      rita.post(`/api/requisitions/${draft.id}/submit`).send(),
      rita.post(`/api/requisitions/${draft.id}/submit`).send(),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('an edit racing a submit never leaves a total that disagrees with the lines', async () => {
    for (let i = 0; i < 5; i++) {
      const draft = await createDraft(rita, { title: `Race ${i}` });
      const [edit, submit] = await Promise.all([
        rita.put(`/api/requisitions/${draft.id}`).send(validPayload({ lineItems: [{ itemName: 'Replaced', quantity: 2, unitPrice: '10.10' }] })),
        rita.post(`/api/requisitions/${draft.id}/submit`).send(),
      ]);
      expect([200, 409]).toContain(edit.status);
      expect([200, 409]).toContain(submit.status);
      const [row] = await prisma.$queryRaw<Array<{ total: string; summed: string; status: string }>>`
        SELECT r.total_amount::text AS total, COALESCE(sum(l.line_total), 0)::text AS summed, r.status::text AS status
        FROM requisitions r LEFT JOIN requisition_line_items l ON l.requisition_id = r.id
        WHERE r.id = ${draft.id}::uuid GROUP BY r.id`;
      expect(Number(row?.total)).toBe(Number(row?.summed));
      // submit must see either the old or the new lines — and if the edit lost the race it must be refused
      if (submit.status === 200 && edit.status === 409) expect(row?.status).toBe('SUBMITTED');
    }
  });
});
