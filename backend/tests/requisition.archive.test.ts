import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { rawRequest } from './helpers/http';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { createDraft, signIn, type Client } from './helpers/requisition';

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

const titles = (res: { body: { data: { items: Array<{ title: string }> } } }) => res.body.data.items.map((i) => i.title);

describe('POST /api/requisitions/:id/archive and /restore', () => {
  it('archives a draft: flagged, hidden from the default list, visible under archived=archived|all', async () => {
    const keep = await createDraft(rita, { title: 'Keep me' });
    const gone = await createDraft(rita, { title: 'Archive me' });
    const res = await rita.post(`/api/requisitions/${gone.id}/archive`).send();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ isArchived: true, status: 'DRAFT' });
    expect(Date.parse(res.body.data.archivedAt)).not.toBeNaN();

    expect(titles(await rita.get('/api/requisitions'))).toEqual(['Keep me']);
    expect(titles(await rita.get('/api/requisitions?archived=archived'))).toEqual(['Archive me']);
    expect(titles(await rita.get('/api/requisitions?archived=all')).sort()).toEqual(['Archive me', 'Keep me']);
    expect((await rita.get(`/api/requisitions/${gone.id}`)).body.data.isArchived).toBe(true); // still readable
    expect(keep.status).toBe('DRAFT');
  });

  it('restores an archived draft with its lines and totals intact', async () => {
    const draft = await createDraft(rita);
    await rita.post(`/api/requisitions/${draft.id}/archive`).send();
    const res = await rita.post(`/api/requisitions/${draft.id}/restore`).send();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ isArchived: false, archivedAt: null, status: 'DRAFT', totalAmount: 4348.47, lineItemCount: 2 });
    expect(titles(await rita.get('/api/requisitions'))).toHaveLength(1);
  });

  it('archiving twice, or restoring something not archived, is a 409', async () => {
    const draft = await createDraft(rita);
    const notArchived = await rita.post(`/api/requisitions/${draft.id}/restore`).send();
    expect(notArchived.status).toBe(409);
    expect(notArchived.body.code).toBe('REQUISITION_NOT_ARCHIVED');

    await rita.post(`/api/requisitions/${draft.id}/archive`).send();
    const twice = await rita.post(`/api/requisitions/${draft.id}/archive`).send();
    expect(twice.status).toBe(409);
    expect(twice.body.code).toBe('REQUISITION_ALREADY_ARCHIVED');
  });

  it('cannot archive a submitted requisition (409 REQUISITION_NOT_DRAFT)', async () => {
    const draft = await createDraft(rita);
    await rita.post(`/api/requisitions/${draft.id}/submit`).send();
    const res = await rita.post(`/api/requisitions/${draft.id}/archive`).send();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REQUISITION_NOT_DRAFT');
    expect((await prisma.requisition.findUniqueOrThrow({ where: { id: draft.id } })).archivedAt).toBeNull();
  });

  it("only the owner can archive/restore: other requesters get 404, an approver gets 403 on a visible one", async () => {
    const draft = await createDraft(rita);
    expect((await sam.post(`/api/requisitions/${draft.id}/archive`).send()).status).toBe(404);
    await rita.post(`/api/requisitions/${draft.id}/archive`).send();
    expect((await sam.post(`/api/requisitions/${draft.id}/restore`).send()).status).toBe(404);

    const other = await createDraft(rita, { title: 'Will be submitted' });
    await rita.post(`/api/requisitions/${other.id}/submit`).send();
    const res = await alan.post(`/api/requisitions/${other.id}/archive`).send();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_REQUISITION_OWNER');
  });

  it('requires authentication, the CSRF header and a valid id', async () => {
    const draft = await createDraft(rita);
    expect((await rawRequest(createApp()).post(`/api/requisitions/${draft.id}/archive`).set('X-Requested-With', 'XMLHttpRequest')).status).toBe(401);
    expect((await rawRequest(createApp()).post(`/api/requisitions/${draft.id}/restore`)).status).toBe(403);
    expect((await rita.post('/api/requisitions/nope/archive').send()).status).toBe(400);
    expect((await rita.post('/api/requisitions/11111111-1111-4111-8111-111111111111/restore').send()).status).toBe(404);
  });
});
