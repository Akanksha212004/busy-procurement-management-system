import { randomUUID } from 'node:crypto';
import express from 'express';
import supertest from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { errorHandler } from '../src/middleware/errorHandler';
import { createExportRateLimiter } from '../src/middleware/rateLimit';
import { MAX_EXPORT_REQUISITIONS, OPEN_COMMITMENT_CSV_HEADER } from '../src/services/commitment.service';
import { rawRequest } from './helpers/http';
import { createApp } from '../src/app';
import { csvObjects, parseCsv } from './helpers/csv';
import { createDraft } from './helpers/requisition';
import {
  DAY_MS,
  buildWorld,
  createApprovedReq,
  createOrderedReq,
  createSubmitted,
  dayOffset,
  firstLineId,
  orderedSingleLine,
  receiveQty,
  setExpectedDelivery,
  type World,
} from './helpers/module5';
import { linesOf, receive } from './helpers/receiving';
import type { Client } from './helpers/requisition';

let w: World;
const URL = '/api/commitments/open/export';

beforeEach(async () => {
  w = await buildWorld();
});

/** supertest only buffers text/* and json by default; text/csv is text, but be explicit about the parser. */
async function download(client: Client, qs = '') {
  const res = await client.get(`${URL}${qs}`).buffer(true).parse((r, cb) => {
    let data = '';
    r.setEncoding('utf8');
    r.on('data', (chunk: string) => (data += chunk));
    r.on('end', () => cb(null, data));
  });
  return { res, text: (res.body as string) ?? '' };
}

describe('GET /api/commitments/open/export — response contract', () => {
  it('is a no-store UTF-8 CSV attachment with a dated filename', async () => {
    const { res, text } = await download(w.rita);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['content-disposition']).toBe(`attachment; filename="open-commitments-${dayOffset(0)}.csv"`);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['ratelimit'] ?? res.headers['ratelimit-policy']).toBeDefined();
    expect(text.startsWith('\uFEFF')).toBe(true);
  });

  it('with no open commitments returns just the header row', async () => {
    const { text } = await download(w.rita);
    const rows = parseCsv(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual([...OPEN_COMMITMENT_CSV_HEADER]);
    expect(text.endsWith('\r\n')).toBe(true);
  });

  it('has the documented columns, including ordered / received / outstanding quantities', () => {
    expect(OPEN_COMMITMENT_CSV_HEADER).toEqual([
      'Requisition Number', 'Title', 'Vendor', 'Department', 'Requester', 'Priority', 'Purchase Order', 'Ordered At (UTC)',
      'Expected Delivery Date', 'Overdue', 'Days Overdue', 'Line', 'Item', 'Unit', 'Ordered Quantity', 'Received Quantity',
      'Outstanding Quantity', 'Unit Price', 'Outstanding Value',
    ]);
  });
});

describe('GET /api/commitments/open/export — content', () => {
  it('writes one row per OPEN line with exact ordered, received and outstanding quantities', async () => {
    // Two lines: 10 boxes @ 10.00 (4 received), 2.500 kg @ 4.20 (fully received -> not open, not exported).
    const id = await createOrderedReq(w.rita, w.alan, 'alan@example.com', {
      title: 'Mixed lines',
      vendorName: 'Acme',
      department: 'Ops',
      priority: 'URGENT',
      lineItems: [
        { itemName: 'Widget', quantity: 10, unit: 'box', unitPrice: '10.00' },
        { itemName: 'Sand', quantity: '2.500', unit: 'kg', unitPrice: '4.20' },
        { itemName: 'Gadget', quantity: '1.500', unit: 'each', unitPrice: '0.15' },
      ],
    });
    const lines = await linesOf(w.rita, id);
    const byName = Object.fromEntries(lines.map((l) => [l.itemName, l.id]));
    expect((await receive(w.rita, id, [{ lineItemId: byName['Widget'], quantity: 4 }, { lineItemId: byName['Sand'], quantity: '2.500' }, { lineItemId: byName['Gadget'], quantity: '0.500' }])).status).toBe(201);
    await setExpectedDelivery(id, dayOffset(-3));

    const rows = csvObjects((await download(w.rita)).text);
    expect(rows).toHaveLength(2); // Sand is fully received
    const [widget, gadget] = rows as [Record<string, string>, Record<string, string>];
    expect(widget).toMatchObject({
      'Requisition Number': expect.stringMatching(/^REQ-\d{6}$/),
      Title: 'Mixed lines',
      Vendor: 'Acme',
      Department: 'Ops',
      Requester: 'Rita Requester',
      Priority: 'URGENT',
      'Purchase Order': 'PO-1001',
      'Expected Delivery Date': dayOffset(-3),
      Overdue: 'Yes',
      'Days Overdue': '3',
      Line: '1',
      Item: 'Widget',
      Unit: 'box',
      'Ordered Quantity': '10.000',
      'Received Quantity': '4.000',
      'Outstanding Quantity': '6.000',
      'Unit Price': '10.00',
      'Outstanding Value': '60.00',
    });
    expect(widget['Ordered At (UTC)']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    // Fractional line: 1.500 x 0.15 = 0.23 total, 0.500 received = 0.08, outstanding 0.15 (half-up, exact decimals).
    expect(gadget).toMatchObject({ Line: '3', 'Ordered Quantity': '1.500', 'Received Quantity': '0.500', 'Outstanding Quantity': '1.000', 'Unit Price': '0.15', 'Outstanding Value': '0.15' });
  });

  it('outstanding quantity + received quantity always equals ordered quantity (no float drift)', async () => {
    const id = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: '0.300', price: '3.33' });
    await receiveQty(w.rita, id, await firstLineId(w.rita, id), '0.100');
    const [row] = csvObjects((await download(w.rita)).text);
    expect(row).toMatchObject({ 'Ordered Quantity': '0.300', 'Received Quantity': '0.100', 'Outstanding Quantity': '0.200' });
  });

  it('only ORDERED requisitions are commitments (not draft / submitted / approved / rejected / received)', async () => {
    await createDraft(w.rita, { title: 'Just a draft' });
    await createSubmitted(w.rita, { title: 'Submitted only' });
    await createApprovedReq(w.rita, w.alan, 'alan@example.com', { title: 'Approved only' });
    const received = await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'All received', qty: 2, price: '5.00' });
    await receiveQty(w.rita, received, await firstLineId(w.rita, received), 2);
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Truly open', qty: 5, price: '2.00' });
    const rows = csvObjects((await download(w.rita)).text);
    expect(rows.map((r) => r['Title'])).toEqual(['Truly open']);
  });

  it('marks on-time, undated and overdue commitments correctly', async () => {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Late', expected: dayOffset(-7) });
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Due today', expected: dayOffset(0) });
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Future', expected: dayOffset(9) });
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Undated', expected: null });
    const rows = csvObjects((await download(w.rita)).text);
    const by = Object.fromEntries(rows.map((r) => [r['Title'], r]));
    expect(by['Late']).toMatchObject({ Overdue: 'Yes', 'Days Overdue': '7' });
    expect(by['Due today']).toMatchObject({ Overdue: 'No', 'Days Overdue': '0' });
    expect(by['Future']).toMatchObject({ Overdue: 'No', 'Days Overdue': '0' });
    expect(by['Undated']).toMatchObject({ Overdue: 'No', 'Expected Delivery Date': '' });
  });

  it('is sorted by requisition number', async () => {
    for (const t of ['First one', 'Second one', 'Third one']) await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: t });
    const rows = csvObjects((await download(w.rita)).text);
    const numbers = rows.map((r) => r['Requisition Number']);
    expect([...numbers].sort()).toEqual(numbers);
    expect(rows.map((r) => r['Title'])).toEqual(['First one', 'Second one', 'Third one']);
  });
});

describe('GET /api/commitments/open/export — authorization and ownership', () => {
  it('a requester exports only their own commitments', async () => {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Rita open' });
    await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { title: 'Sam open' });
    expect(csvObjects((await download(w.rita)).text).map((r) => r['Title'])).toEqual(['Rita open']);
    expect(csvObjects((await download(w.sam)).text).map((r) => r['Title'])).toEqual(['Sam open']);
  });

  it('an approver exports every requester\'s commitments, and the file is identical for both approvers', async () => {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Rita open' });
    await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { title: 'Sam open' });
    const a = (await download(w.alan)).text;
    const b = (await download(w.bea)).text;
    expect(csvObjects(a).map((r) => r['Title'])).toEqual(['Rita open', 'Sam open']);
    expect(csvObjects(a).map((r) => [r['Requisition Number'], r['Title'], r['Outstanding Quantity']])).toEqual(csvObjects(b).map((r) => [r['Requisition Number'], r['Title'], r['Outstanding Quantity']]));
  });

  it('cannot be widened by filters (a requester filtering for someone else\'s vendor gets only the header)', async () => {
    await orderedSingleLine(w.sam, w.bea, 'bea@example.com', { title: 'Sam open', vendorName: 'SamVendor' });
    const { text } = await download(w.rita, '?vendor=samvendor');
    expect(parseCsv(text)).toHaveLength(1);
  });

  it('requires authentication', async () => {
    const res = await rawRequest(createApp()).get(URL);
    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.text).not.toContain('Requisition Number');
  });
});

describe('GET /api/commitments/open/export — filters and validation', () => {
  async function seed() {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Late Acme IT', vendorName: 'Acme Corp', department: 'IT', priority: 'HIGH', expected: dayOffset(-2) });
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'On time Acme Ops', vendorName: 'acme corp', department: 'Ops', priority: 'LOW', expected: dayOffset(6) });
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Late Globex IT', vendorName: 'Globex', department: 'it', priority: 'HIGH', expected: dayOffset(-9) });
  }
  const titles = async (qs: string) => csvObjects((await download(w.rita, qs)).text).map((r) => r['Title']);

  it('overdue=true keeps only late commitments', async () => {
    await seed();
    expect(await titles('?overdue=true')).toEqual(['Late Acme IT', 'Late Globex IT']);
    expect(await titles('?overdue=false')).toHaveLength(3);
  });

  it('vendor (contains, case-insensitive), department (exact, case-insensitive) and priority', async () => {
    await seed();
    expect(await titles('?vendor=ACME')).toEqual(['Late Acme IT', 'On time Acme Ops']);
    expect(await titles('?department=IT')).toEqual(['Late Acme IT', 'Late Globex IT']);
    expect(await titles('?department=I')).toEqual([]);
    expect(await titles('?priority=LOW')).toEqual(['On time Acme Ops']);
    expect(await titles('?department=%25')).toEqual([]); // "%" is a literal, not a wildcard
  });

  it('filters combine with AND', async () => {
    await seed();
    expect(await titles('?overdue=true&vendor=acme&department=it&priority=HIGH')).toEqual(['Late Acme IT']);
    expect(await titles('?overdue=true&priority=LOW')).toEqual([]);
  });

  it.each(['overdue=maybe', 'priority=CRITICAL', 'vendor=', 'department=', `vendor=${'x'.repeat(151)}`])('rejects %s with a JSON 400 (no CSV)', async (qs) => {
    const res = await w.rita.get(`${URL}?${qs}`);
    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.headers['content-disposition']).toBeUndefined();
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/commitments/open/export — CSV safety', () => {
  it('neutralises spreadsheet formulas in every user-controlled column and keeps the file parseable', async () => {
    await prisma.user.update({ where: { id: w.ids.rita }, data: { name: '=HYPERLINK("http://evil.example","click")' } });
    await createOrderedReq(w.rita, w.alan, 'alan@example.com', {
      title: '+cmd|calc!A1',
      vendorName: '@SUM(1+1)',
      department: '-2+3',
      lineItems: [
        { itemName: '=1+1', quantity: 1, unit: '=u', unitPrice: '1.00' },
        { itemName: 'Pens, "blue"\nfine point', quantity: 1, unit: 'box', unitPrice: '2.00' },
      ],
    });
    const { text } = await download(w.rita);
    const rows = csvObjects(text);
    expect(rows).toHaveLength(2);
    const [first, second] = rows as [Record<string, string>, Record<string, string>];
    expect(first['Title']).toBe("'+cmd|calc!A1");
    expect(first['Vendor']).toBe("'@SUM(1+1)");
    expect(first['Department']).toBe("'-2+3");
    expect(first['Requester']).toBe("'=HYPERLINK(\"http://evil.example\",\"click\")");
    expect(first['Item']).toBe("'=1+1");
    expect(first['Unit']).toBe("'=u");
    // Embedded comma, quote and newline survive a strict parse unchanged.
    expect(second['Item']).toBe('Pens, "blue"\nfine point');
    // No data cell of the whole file starts with a formula trigger.
    for (const row of parseCsv(text).slice(1)) for (const cell of row) expect(cell).not.toMatch(/^[=+\-@\t\r]/);
  });

  it('never writes server-computed numbers with a leading sign or exponent', async () => {
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { qty: '0.001', price: '1000.00' });
    const [row] = csvObjects((await download(w.rita)).text);
    for (const col of ['Ordered Quantity', 'Received Quantity', 'Outstanding Quantity', 'Unit Price', 'Outstanding Value']) {
      expect(row![col], col).toMatch(/^\d+\.\d+$/);
    }
  });
});

/** Direct inserts of valid ORDERED requisitions (the HTTP flow takes ~6 requests each). */
async function bulkOrdered(count: number, opts: { vendorName: string; withLines?: boolean }) {
  const base = Date.now();
  const ids = Array.from({ length: count }, () => randomUUID());
  const CHUNK = 2000;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    await prisma.requisition.createMany({
      data: slice.map((id, j) => ({
        id,
        title: `Bulk ${i + j}`,
        vendorName: opts.vendorName,
        status: 'ORDERED' as const,
        totalAmount: '30.00',
        requesterId: w.ids.rita,
        submittedAt: new Date(base),
        assignedApproverId: w.ids.alan,
        assignedAt: new Date(base),
        decidedAt: new Date(base),
        decidedById: w.ids.alan,
        orderedAt: new Date(base),
        orderedById: w.ids.alan,
        expectedDeliveryDate: new Date(base - 2 * DAY_MS),
      })),
    });
  }
  if (opts.withLines) {
    await prisma.requisitionLineItem.createMany({
      data: ids.flatMap((id) => [
        { requisitionId: id, lineNumber: 1, itemName: 'Open line', quantity: '3.000', unitPrice: '10.00', lineTotal: '30.00', receivedQuantity: '1.000' },
        // Fully received sibling line: must NOT be exported.
        { requisitionId: id, lineNumber: 2, itemName: 'Done line', quantity: '1.000', unitPrice: '0.00', lineTotal: '0.00', receivedQuantity: '1.000' },
      ]),
    });
  }
  return ids;
}

describe('GET /api/commitments/open/export — volume', () => {
  it('streams more than one batch (1,100 requisitions) in order, with no duplicates or gaps', async () => {
    await bulkOrdered(1100, { vendorName: 'BulkVendor', withLines: true });
    const { res, text } = await download(w.rita);
    expect(res.status).toBe(200);
    const rows = csvObjects(text);
    expect(rows).toHaveLength(1100); // one open line each; the fully received line is skipped
    const numbers = rows.map((r) => Number((r['Requisition Number'] ?? '').slice(4)));
    expect(new Set(numbers).size).toBe(1100);
    expect([...numbers].sort((a, b) => a - b)).toEqual(numbers);
    expect(rows[0]).toMatchObject({ Item: 'Open line', 'Outstanding Quantity': '2.000', 'Outstanding Value': '20.00', Overdue: 'Yes', 'Days Overdue': '2' });
  }, 60_000);

  it('rejects an export larger than the cap with 413 and tells the caller to narrow it', async () => {
    await bulkOrdered(MAX_EXPORT_REQUISITIONS + 1, { vendorName: 'HugeVendor' });
    const res = await w.rita.get(URL);
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('EXPORT_TOO_LARGE');
    expect(res.body.message).toMatch(/filters/i);
    expect(res.headers['content-disposition']).toBeUndefined();
    // Narrowing the export makes it work again.
    await orderedSingleLine(w.rita, w.alan, 'alan@example.com', { title: 'Small one', vendorName: 'TinyVendor' });
    const ok = await download(w.rita, '?vendor=tinyvendor');
    expect(ok.res.status).toBe(200);
    expect(csvObjects(ok.text).map((r) => r['Title'])).toEqual(['Small one']);
  }, 120_000);
});

describe('export rate limiter', () => {
  function appWithLimit(max: number) {
    const app = express();
    app.use((req, _res, next) => {
      req.user = { id: String(req.header('x-test-user') ?? 'anonymous') } as never;
      next();
    });
    app.get('/export', createExportRateLimiter({ windowMs: 60_000, max }), (_req, res) => {
      res.type('text/csv').send('ok');
    });
    app.use(errorHandler);
    return supertest(app);
  }

  it('answers 429 RATE_LIMITED once a user exceeds the window, without affecting other users', async () => {
    const api = appWithLimit(2);
    expect((await api.get('/export').set('x-test-user', 'u1')).status).toBe(200);
    expect((await api.get('/export').set('x-test-user', 'u1')).status).toBe(200);
    const blocked = await api.get('/export').set('x-test-user', 'u1');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
    expect((await api.get('/export').set('x-test-user', 'u2')).status).toBe(200);
  });

  it('counts successful exports too (unlike the login limiter)', async () => {
    const api = appWithLimit(1);
    expect((await api.get('/export').set('x-test-user', 'solo')).status).toBe(200);
    expect((await api.get('/export').set('x-test-user', 'solo')).status).toBe(429);
  });
});
