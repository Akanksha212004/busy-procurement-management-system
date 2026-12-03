import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createDraft } from './helpers/requisition';
import { DAY_MS, buildWorld, createSubmitted, dayOffset, orderedSingleLine, setExpectedDelivery, type World } from './helpers/module5';

let w: World;

beforeEach(async () => {
  w = await buildWorld();
});

const titles = (res: { body: { data: { items: Array<{ title: string }> } } }) => res.body.data.items.map((i) => i.title);

/** Rita's catalogue: varied vendor / department / priority / amount / dates so every filter has something to bite on. */
async function seedCatalogue() {
  const mk = (overrides: Record<string, unknown>) => createDraft(w.rita, overrides);
  const a = await mk({ title: 'Alpha laptops', vendorName: 'Acme Corp', department: 'Engineering', priority: 'HIGH', neededBy: '2099-03-10', lineItems: [{ itemName: 'Ultrabook', quantity: 2, unitPrice: '1000.00' }] }); // 2000
  const b = await mk({ title: 'Bravo chairs', vendorName: 'Globex', department: 'Facilities', priority: 'LOW', neededBy: '2099-01-05', lineItems: [{ itemName: 'Ergonomic chair', quantity: 10, unitPrice: '150.00' }] }); // 1500
  const c = await mk({ title: 'Charlie paper', vendorName: 'acme corp', department: 'engineering', priority: 'URGENT', neededBy: null, lineItems: [{ itemName: 'A4 paper', quantity: 100, unitPrice: '5.50' }] }); // 550
  const d = await mk({ title: 'Delta servers', vendorName: 'Initech', department: 'IT', priority: 'MEDIUM', neededBy: '2099-02-20', lineItems: [{ itemName: 'Rack server', quantity: 1, unitPrice: '9999.99' }] }); // 9999.99
  // Spread creation dates: a = 10 days ago, b = 5 days ago, c = 2 days ago, d = today.
  await prisma.requisition.update({ where: { id: a.id }, data: { createdAt: new Date(Date.now() - 10 * DAY_MS) } });
  await prisma.requisition.update({ where: { id: b.id }, data: { createdAt: new Date(Date.now() - 5 * DAY_MS) } });
  await prisma.requisition.update({ where: { id: c.id }, data: { createdAt: new Date(Date.now() - 2 * DAY_MS) } });
  return { a, b, c, d };
}

describe('GET /api/requisitions — server-side search, filters, sort, pagination', () => {
  it('keeps the original response shape and defaults (backwards compatible)', async () => {
    await seedCatalogue();
    const res = await w.rita.get('/api/requisitions');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ page: 1, pageSize: 20, total: 4, totalPages: 1 });
    expect(Object.keys(res.body.data).sort()).toEqual(['items', 'page', 'pageSize', 'total', 'totalPages']);
  });

  describe('filters', () => {
    it('priority', async () => {
      await seedCatalogue();
      expect(titles(await w.rita.get('/api/requisitions?priority=HIGH'))).toEqual(['Alpha laptops']);
      expect((await w.rita.get('/api/requisitions?priority=URGENT')).body.data.total).toBe(1);
    });

    it('department is a case-insensitive exact match', async () => {
      await seedCatalogue();
      const res = await w.rita.get('/api/requisitions?department=ENGINEERING&sortBy=title&sortOrder=asc');
      expect(titles(res)).toEqual(['Alpha laptops', 'Charlie paper']);
      expect((await w.rita.get('/api/requisitions?department=Engine')).body.data.total).toBe(0);
    });

    it('vendor is a case-insensitive contains match', async () => {
      await seedCatalogue();
      expect(titles(await w.rita.get('/api/requisitions?vendor=ACME&sortBy=title&sortOrder=asc'))).toEqual(['Alpha laptops', 'Charlie paper']);
      expect(titles(await w.rita.get('/api/requisitions?vendor=glob'))).toEqual(['Bravo chairs']);
    });

    it('amount range is inclusive and exact', async () => {
      await seedCatalogue();
      expect(titles(await w.rita.get('/api/requisitions?minAmount=1500&maxAmount=2000&sortBy=totalAmount&sortOrder=asc'))).toEqual(['Bravo chairs', 'Alpha laptops']);
      expect(titles(await w.rita.get('/api/requisitions?minAmount=9999.99'))).toEqual(['Delta servers']);
      expect((await w.rita.get('/api/requisitions?minAmount=9999.995')).status).toBe(400);
      expect((await w.rita.get('/api/requisitions?maxAmount=549.99')).body.data.total).toBe(0);
      expect(titles(await w.rita.get('/api/requisitions?maxAmount=550'))).toEqual(['Charlie paper']);
    });

    it('created date range is inclusive of both days (UTC)', async () => {
      const { a, b, c } = await seedCatalogue();
      void a; void c;
      const day = (n: number) => dayOffset(-n);
      expect(titles(await w.rita.get(`/api/requisitions?createdFrom=${day(5)}&createdTo=${day(5)}`))).toEqual(['Bravo chairs']);
      expect((await w.rita.get(`/api/requisitions?createdFrom=${day(5)}&createdTo=${day(2)}`)).body.data.total).toBe(2);
      expect((await w.rita.get(`/api/requisitions?createdFrom=${day(1)}`)).body.data.total).toBe(1); // only "today" (Delta)
      expect((await w.rita.get(`/api/requisitions?createdTo=${day(11)}`)).body.data.total).toBe(0);
      expect(b.id).toBeTruthy();
    });

    it('needed-by range excludes requisitions without a date', async () => {
      await seedCatalogue();
      const res = await w.rita.get('/api/requisitions?neededFrom=2099-01-01&neededTo=2099-02-28&sortBy=neededBy&sortOrder=asc');
      expect(titles(res)).toEqual(['Bravo chairs', 'Delta servers']);
    });

    it('status and archived combine with the new filters', async () => {
      const { a } = await seedCatalogue();
      await w.rita.post(`/api/requisitions/${a.id}/archive`).send();
      expect((await w.rita.get('/api/requisitions?priority=HIGH')).body.data.total).toBe(0);
      expect((await w.rita.get('/api/requisitions?priority=HIGH&archived=archived')).body.data.total).toBe(1);
      expect((await w.rita.get('/api/requisitions?priority=HIGH&archived=all&status=DRAFT')).body.data.total).toBe(1);
      expect((await w.rita.get('/api/requisitions?priority=HIGH&archived=all&status=SUBMITTED')).body.data.total).toBe(0);
    });

    it('overdue=true returns only ORDERED requisitions past their expected delivery date', async () => {
      await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Late one', expected: dayOffset(-3) });
      await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'On time one', expected: dayOffset(4) });
      await createSubmitted(w.rita, { title: 'Not ordered' });
      expect(titles(await w.rita.get('/api/requisitions?overdue=true'))).toEqual(['Late one']);
      expect((await w.rita.get('/api/requisitions?overdue=false')).body.data.total).toBe(3);
    });

    it('requesterId narrows what an approver sees but can never widen it', async () => {
      await createSubmitted(w.rita, { title: 'Rita submitted' });
      await createSubmitted(w.sam, { title: 'Sam submitted' });
      await createDraft(w.rita, { title: 'Rita draft' });
      expect(titles(await w.alan.get(`/api/requisitions?requesterId=${w.ids.sam}`))).toEqual(['Sam submitted']);
      // Rita's draft is invisible to the approver even when filtering for exactly her.
      expect(titles(await w.alan.get(`/api/requisitions?requesterId=${w.ids.rita}`))).toEqual(['Rita submitted']);
      // A requester asking for somebody else's id simply gets nothing.
      expect((await w.rita.get(`/api/requisitions?requesterId=${w.ids.sam}`)).body.data.total).toBe(0);
    });

    it('combines every filter with AND', async () => {
      await seedCatalogue();
      const res = await w.rita.get('/api/requisitions?vendor=acme&priority=URGENT&department=engineering&maxAmount=600&q=paper&status=DRAFT');
      expect(titles(res)).toEqual(['Charlie paper']);
      expect((await w.rita.get('/api/requisitions?vendor=acme&priority=LOW')).body.data.total).toBe(0);
    });
  });

  describe('free-text search (q)', () => {
    it('matches title, vendor, description, line item name, PO number and requisition number', async () => {
      const { a } = await seedCatalogue();
      expect(titles(await w.rita.get('/api/requisitions?q=bravo'))).toEqual(['Bravo chairs']); // title
      expect(titles(await w.rita.get('/api/requisitions?q=initech'))).toEqual(['Delta servers']); // vendor
      expect(titles(await w.rita.get('/api/requisitions?q=ultrabook'))).toEqual(['Alpha laptops']); // line item
      expect(titles(await w.rita.get('/api/requisitions?q=replacement'))).toHaveLength(4); // description of the standard payload
      const num = (await w.rita.get(`/api/requisitions/${a.id}`)).body.data.requisitionNumber as string;
      expect(titles(await w.rita.get(`/api/requisitions?q=${num}`))).toEqual(['Alpha laptops']);
      expect(titles(await w.rita.get(`/api/requisitions?q=${Number(num.slice(4))}`))).toEqual(['Alpha laptops']);
      const ordered = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'PO holder' });
      expect(ordered).toBeTruthy();
      expect(titles(await w.rita.get('/api/requisitions?q=po-1001'))).toEqual(['PO holder']);
    });

    it('treats % and _ literally (in q, vendor and department) and is safe against SQL injection strings', async () => {
      await seedCatalogue();
      await createDraft(w.rita, { title: 'Discount', vendorName: '50% off Co', department: '100%' });
      // Literal matches work...
      expect(titles(await w.rita.get(`/api/requisitions?q=${encodeURIComponent('50% off')}`))).toEqual(['Discount']);
      expect(titles(await w.rita.get(`/api/requisitions?vendor=${encodeURIComponent('%')}`))).toEqual(['Discount']);
      expect(titles(await w.rita.get(`/api/requisitions?department=${encodeURIComponent('100%')}`))).toEqual(['Discount']);
      // ...and wildcards no longer match everything.
      expect((await w.rita.get(`/api/requisitions?department=${encodeURIComponent('%')}`)).body.data.total).toBe(0);
      expect((await w.rita.get(`/api/requisitions?department=${encodeURIComponent('Engineerin_')}`)).body.data.total).toBe(0);
      expect((await w.rita.get(`/api/requisitions?q=${encodeURIComponent('Alph_ lap%')}`)).body.data.total).toBe(0);
      expect((await w.rita.get(`/api/requisitions?q=${encodeURIComponent('\\')}`)).body.data.total).toBe(0);
      expect((await w.rita.get(`/api/requisitions?q=${encodeURIComponent('%')}`)).body.data.total).toBe(1); // only the literal "50% off"
      expect((await w.rita.get(`/api/requisitions?q=${encodeURIComponent('_____')}`)).body.data.total).toBe(0);
      const inj = await w.rita.get(`/api/requisitions?q=${encodeURIComponent("'; DROP TABLE requisitions; --")}`);
      expect(inj.status).toBe(200);
      expect(inj.body.data.total).toBe(0);
      expect(await prisma.requisition.count()).toBe(5);
    });

    it('rejects an over-long search term', async () => {
      expect((await w.rita.get(`/api/requisitions?q=${'x'.repeat(101)}`)).status).toBe(400);
    });
  });

  describe('sorting', () => {
    it.each([
      ['title', 'asc', ['Alpha laptops', 'Bravo chairs', 'Charlie paper', 'Delta servers']],
      ['title', 'desc', ['Delta servers', 'Charlie paper', 'Bravo chairs', 'Alpha laptops']],
      ['totalAmount', 'asc', ['Charlie paper', 'Bravo chairs', 'Alpha laptops', 'Delta servers']],
      ['totalAmount', 'desc', ['Delta servers', 'Alpha laptops', 'Bravo chairs', 'Charlie paper']],
      ['priority', 'asc', ['Bravo chairs', 'Delta servers', 'Alpha laptops', 'Charlie paper']], // LOW < MEDIUM < HIGH < URGENT
      ['priority', 'desc', ['Charlie paper', 'Alpha laptops', 'Delta servers', 'Bravo chairs']],
      ['createdAt', 'asc', ['Alpha laptops', 'Bravo chairs', 'Charlie paper', 'Delta servers']],
      ['createdAt', 'desc', ['Delta servers', 'Charlie paper', 'Bravo chairs', 'Alpha laptops']],
      ['requisitionNumber', 'asc', ['Alpha laptops', 'Bravo chairs', 'Charlie paper', 'Delta servers']],
    ])('sortBy=%s %s', async (sortBy, order, expected) => {
      await seedCatalogue();
      expect(titles(await w.rita.get(`/api/requisitions?sortBy=${sortBy}&sortOrder=${order}`))).toEqual(expected);
    });

    it('sorts by status in lifecycle order', async () => {
      await createDraft(w.rita, { title: 'Draft one' });
      await createSubmitted(w.rita, { title: 'Submitted one' });
      await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Ordered one' });
      expect(titles(await w.rita.get('/api/requisitions?sortBy=status&sortOrder=asc'))).toEqual(['Draft one', 'Submitted one', 'Ordered one']);
      expect(titles(await w.rita.get('/api/requisitions?sortBy=status&sortOrder=desc'))).toEqual(['Ordered one', 'Submitted one', 'Draft one']);
    });

    it('puts missing dates LAST in both directions for the new nullable sort columns', async () => {
      const a = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Soon', expected: dayOffset(2) });
      await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Later', expected: dayOffset(9) });
      await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Undated', expected: null });
      await createDraft(w.rita, { title: 'Never submitted' });
      expect(a).toBeTruthy();
      expect(titles(await w.rita.get('/api/requisitions?status=ORDERED&sortBy=expectedDeliveryDate&sortOrder=asc'))).toEqual(['Soon', 'Later', 'Undated']);
      expect(titles(await w.rita.get('/api/requisitions?status=ORDERED&sortBy=expectedDeliveryDate&sortOrder=desc'))).toEqual(['Later', 'Soon', 'Undated']);
      const bySubmitted = titles(await w.rita.get('/api/requisitions?sortBy=submittedAt&sortOrder=desc'));
      expect(bySubmitted[bySubmitted.length - 1]).toBe('Never submitted');
      const bySubmittedAsc = titles(await w.rita.get('/api/requisitions?sortBy=submittedAt&sortOrder=asc'));
      expect(bySubmittedAsc[bySubmittedAsc.length - 1]).toBe('Never submitted');
    });

    it('sort order is deterministic when values tie (id tiebreaker)', async () => {
      for (let i = 0; i < 6; i++) await createDraft(w.rita, { title: 'Same title', priority: 'LOW' });
      const one = (await w.rita.get('/api/requisitions?sortBy=priority&sortOrder=asc&pageSize=100')).body.data.items.map((r: { id: string }) => r.id);
      const two = (await w.rita.get('/api/requisitions?sortBy=priority&sortOrder=asc&pageSize=100')).body.data.items.map((r: { id: string }) => r.id);
      expect(one).toEqual(two);
    });
  });

  describe('pagination', () => {
    it('returns correct totals, page slices and never overlaps or drops a row', async () => {
      for (let i = 1; i <= 7; i++) await createDraft(w.rita, { title: `Item ${String(i).padStart(2, '0')}` });
      const seen: string[] = [];
      for (const page of [1, 2, 3, 4]) {
        const res = await w.rita.get(`/api/requisitions?pageSize=3&page=${page}&sortBy=title&sortOrder=asc`);
        expect(res.body.data).toMatchObject({ page, pageSize: 3, total: 7, totalPages: 3 });
        seen.push(...titles(res));
      }
      expect(seen).toEqual(['Item 01', 'Item 02', 'Item 03', 'Item 04', 'Item 05', 'Item 06', 'Item 07']);
    });

    it('total reflects the active filters, not the table size', async () => {
      await seedCatalogue();
      const res = await w.rita.get('/api/requisitions?vendor=acme&pageSize=1');
      expect(res.body.data).toMatchObject({ total: 2, totalPages: 2 });
      expect(res.body.data.items).toHaveLength(1);
    });

    it('a page past the end is empty (not an error) and totalPages is at least 1', async () => {
      const res = await w.rita.get('/api/requisitions?page=9');
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ items: [], total: 0, totalPages: 1 });
    });
  });

  describe('visibility is never widened by filters', () => {
    it("an approver cannot reach other people's drafts with status, q, vendor or requesterId", async () => {
      await createDraft(w.rita, { title: 'Hidden draft', vendorName: 'SecretVendor' });
      for (const qs of ['status=DRAFT', 'q=hidden', 'vendor=secret', `requesterId=${w.ids.rita}`, 'archived=all&status=DRAFT']) {
        const res = await w.alan.get(`/api/requisitions?${qs}`);
        expect(res.status, qs).toBe(200);
        expect(res.body.data.total, qs).toBe(0);
      }
    });

    it("a requester never sees another requester's rows", async () => {
      await createSubmitted(w.sam, { title: 'Sam only', vendorName: 'SamVendor' });
      for (const qs of ['q=sam', 'vendor=samvendor', `requesterId=${w.ids.sam}`, 'priority=HIGH', 'status=SUBMITTED']) {
        expect((await w.rita.get(`/api/requisitions?${qs}`)).body.data.total, qs).toBe(0);
      }
    });

    it('overdue=true as an approver includes everyone\'s ordered requisitions but nothing else', async () => {
      await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { title: 'Sam late', expected: dayOffset(-1) });
      expect(titles(await w.alan.get('/api/requisitions?overdue=true'))).toEqual(['Sam late']);
      expect((await w.rita.get('/api/requisitions?overdue=true')).body.data.total).toBe(0);
    });
  });

  describe('validation', () => {
    it.each([
      'priority=CRITICAL',
      'department=',
      'vendor=',
      'requesterId=not-a-uuid',
      'createdFrom=2026-13-40',
      'createdFrom=yesterday',
      'neededTo=2026-02-30',
      'minAmount=-5',
      'minAmount=abc',
      'maxAmount=1e3',
      'minAmount=1.234',
      'overdue=yes',
      'sortBy=password',
      'sortBy=vendorName;drop',
      'sortOrder=sideways',
      'createdFrom=2026-12-02&createdTo=2026-12-01',
      'neededFrom=2099-02-01&neededTo=2099-01-01',
      'minAmount=100&maxAmount=50',
    ])('rejects %s with 400 VALIDATION_ERROR', async (qs) => {
      const res = await w.rita.get(`/api/requisitions?${qs}`);
      expect(res.status, qs).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(Object.keys(res.body.details).length).toBeGreaterThan(0);
    });

    it('keeps rejecting the old invalid inputs', async () => {
      for (const qs of ['pageSize=1000', 'page=0', 'status=BOGUS', 'archived=maybe', 'mine=yes', 'assignedToMe=yes']) {
        expect((await w.rita.get(`/api/requisitions?${qs}`)).status, qs).toBe(400);
      }
    });
  });

  it('expected delivery date edits are reflected in the overdue filter immediately', async () => {
    const id = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Moves', expected: dayOffset(5) });
    expect((await w.rita.get('/api/requisitions?overdue=true')).body.data.total).toBe(0);
    await setExpectedDelivery(id, dayOffset(-1));
    expect((await w.rita.get('/api/requisitions?overdue=true')).body.data.total).toBe(1);
  });
});
