import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { createApp } from '../src/app';
import { rawRequest } from './helpers/http';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';
import { FUTURE_DATE, signIn, validPayload, type Client } from './helpers/requisition';

let rita: Client;

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com');
  rita = await signIn('rita@example.com', REQUESTER_PASSWORD);
});

describe('POST /api/requisitions — success', () => {
  it('creates a DRAFT with several line items and backend-computed Decimal totals', async () => {
    const res = await rita.post('/api/requisitions').send(validPayload());
    expect(res.status).toBe(201);
    const r = res.body.data;
    expect(r).toMatchObject({
      status: 'DRAFT',
      title: 'Laptops for the design team',
      priority: 'HIGH',
      neededBy: FUTURE_DATE,
      totalAmount: 4348.47, // 3 x 1299.99 + 3 x 149.50
      lineItemCount: 2,
      isArchived: false,
      submittedAt: null,
    });
    expect(r.requisitionNumber).toMatch(/^REQ-\d{6}$/);
    expect(r.lineItems).toHaveLength(2);
    expect(r.lineItems[0]).toMatchObject({ lineNumber: 1, quantity: 3, unitPrice: 1299.99, lineTotal: 3899.97, unit: 'each' });
    expect(r.lineItems[1]).toMatchObject({ lineNumber: 2, quantity: 3, unitPrice: 149.5, lineTotal: 448.5, unit: 'each' });
    expect(res.body.meta.requestId).toBeTruthy();
  });

  it('stores exact decimals in the database', async () => {
    const res = await rita.post('/api/requisitions').send(
      validPayload({ lineItems: [{ itemName: 'Cable', quantity: '1.005', unitPrice: '1.00' }, { itemName: 'Tape', quantity: 3, unitPrice: '0.10' }] }),
    );
    expect(res.status).toBe(201);
    const rows = await prisma.$queryRaw<Array<{ total_amount: string; totals: string[] }>>`
      SELECT r.total_amount::text AS total_amount, array_agg(l.line_total::text ORDER BY l.line_number) AS totals
      FROM requisitions r JOIN requisition_line_items l ON l.requisition_id = r.id GROUP BY r.id`;
    expect(rows[0]?.totals).toEqual(['1.01', '0.30']);
    expect(rows[0]?.total_amount).toBe('1.31');
  });

  it('takes the requester from the session and defaults the department to theirs', async () => {
    const res = await rita.post('/api/requisitions').send(validPayload());
    const me = await prisma.user.findUniqueOrThrow({ where: { email: 'rita@example.com' } });
    expect(res.body.data.requester).toMatchObject({ id: me.id, email: 'rita@example.com' });
    expect(res.body.data.department).toBe(me.department);

    const explicit = await rita.post('/api/requisitions').send(validPayload({ department: 'Design' }));
    expect(explicit.body.data.department).toBe('Design');
  });

  it('assigns increasing requisition numbers', async () => {
    const a = await rita.post('/api/requisitions').send(validPayload());
    const b = await rita.post('/api/requisitions').send(validPayload());
    expect(a.body.data.requisitionNumber).toBe('REQ-000001');
    expect(b.body.data.requisitionNumber).toBe('REQ-000002');
  });

  it('accepts a minimal draft (title only) with a zero total', async () => {
    const res = await rita.post('/api/requisitions').send({ title: 'Just an idea' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'DRAFT', totalAmount: 0, lineItemCount: 0, priority: 'MEDIUM', neededBy: null, lineItems: [] });
  });

  it('stores and returns vendorName (trimmed), defaulting to an empty string', async () => {
    const withVendor = await rita.post('/api/requisitions').send(validPayload({ vendorName: '  Acme Supplies Ltd  ' }));
    expect(withVendor.status).toBe(201);
    expect(withVendor.body.data.vendorName).toBe('Acme Supplies Ltd');
    const stored = await prisma.requisition.findUniqueOrThrow({ where: { id: withVendor.body.data.id } });
    expect(stored.vendorName).toBe('Acme Supplies Ltd');

    const without = await rita.post('/api/requisitions').send(validPayload());
    expect(without.body.data.vendorName).toBe('');
  });

  it('returns itemName, optional description, quantity, unitPrice and a server-calculated lineTotal per line', async () => {
    const res = await rita.post('/api/requisitions').send(
      validPayload({
        lineItems: [
          { itemName: 'Ergonomic chair', description: 'Mesh back, black', quantity: 4, unitPrice: '249.99' },
          { itemName: 'Desk lamp', quantity: '2.5', unitPrice: '19.99' },
        ],
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.data.lineItems[0]).toMatchObject({
      itemName: 'Ergonomic chair',
      description: 'Mesh back, black',
      quantity: 4,
      unitPrice: 249.99,
      lineTotal: 999.96,
    });
    // description is optional and defaults to ''; 2.5 x 19.99 = 49.975 -> 49.98 (half-up)
    expect(res.body.data.lineItems[1]).toMatchObject({ itemName: 'Desk lamp', description: '', quantity: 2.5, unitPrice: 19.99, lineTotal: 49.98 });
    expect(res.body.data.totalAmount).toBe(1049.94);
  });
});

describe('POST /api/requisitions — role restriction', () => {
  it('rejects an APPROVER with 403 FORBIDDEN and creates nothing', async () => {
    const alan = await signIn('alan@example.com', APPROVER_PASSWORD);
    const res = await alan.post('/api/requisitions').send(validPayload());
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN', status: 403 });
    expect(await prisma.requisition.count()).toBe(0);
  });

  it('returns 403 for an APPROVER even when the body is invalid (role is checked before validation)', async () => {
    const alan = await signIn('alan@example.com', APPROVER_PASSWORD);
    const res = await alan.post('/api/requisitions').send({});
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });
});

describe('POST /api/requisitions — invalid input', () => {
  const expectInvalid = async (body: unknown, field?: string) => {
    const res = await rita.post('/api/requisitions').send(body as object);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
    if (field) expect(Object.keys(res.body.details)).toContain(field);
    expect(await prisma.requisition.count()).toBe(0); // nothing half-saved
    return res;
  };
  const line = (over: Record<string, unknown> = {}) => ({ itemName: 'Item', quantity: 1, unitPrice: 10, ...over });

  it('requires a title of at least 3 characters', async () => {
    await expectInvalid({}, 'title');
    await expectInvalid({ title: 'ab' }, 'title');
    await expectInvalid({ title: '   ' }, 'title');
  });

  it('rejects server-owned fields instead of silently ignoring them', async () => {
    for (const key of ['totalAmount', 'status', 'requesterId', 'archivedAt', 'submittedAt', 'requisitionNumber']) {
      const res = await expectInvalid(validPayload({ [key]: key === 'status' ? 'SUBMITTED' : 1 }), key);
      expect(res.body.details[key]).toEqual(['This field is not allowed.']);
    }
    await expectInvalid(validPayload({ lineItems: [line({ lineTotal: 1 })] }), 'lineItems.0.lineTotal');
  });

  it('rejects non-positive, malformed and over-precise quantities', async () => {
    await expectInvalid({ title: 'Valid title', lineItems: [line({ quantity: 0 })] }, 'lineItems.0.quantity');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ quantity: -2 })] }, 'lineItems.0.quantity');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ quantity: '1.2345' })] }, 'lineItems.0.quantity');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ quantity: 'abc' })] }, 'lineItems.0.quantity');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ quantity: null })] }, 'lineItems.0.quantity');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ quantity: 1e-7 })] }, 'lineItems.0.quantity');
  });

  it('rejects negative, malformed and over-precise unit prices (including float artefacts)', async () => {
    await expectInvalid({ title: 'Valid title', lineItems: [line({ unitPrice: -0.01 })] }, 'lineItems.0.unitPrice');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ unitPrice: '10.999' })] }, 'lineItems.0.unitPrice');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ unitPrice: 0.1 + 0.2 })] }, 'lineItems.0.unitPrice');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ unitPrice: '1,000' })] }, 'lineItems.0.unitPrice');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ unitPrice: undefined })] }, 'lineItems.0.unitPrice');
  });

  it('validates vendor name length and type', async () => {
    await expectInvalid(validPayload({ vendorName: 'x'.repeat(151) }), 'vendorName');
    await expectInvalid(validPayload({ vendorName: 123 }), 'vendorName');
  });

  it('validates line item names, descriptions, units and ids', async () => {
    await expectInvalid({ title: 'Valid title', lineItems: [line({ itemName: '  ' })] }, 'lineItems.0.itemName');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ itemName: undefined })] }, 'lineItems.0.itemName');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ itemName: 'x'.repeat(256) })] }, 'lineItems.0.itemName');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ description: 'x'.repeat(256) })] }, 'lineItems.0.description');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ unit: 'x'.repeat(21) })] }, 'lineItems.0.unit');
    await expectInvalid({ title: 'Valid title', lineItems: [line({ id: 'not-a-uuid' })] }, 'lineItems.0.id');
    // well-formed ids are still refused on create (the server assigns them)
    await expectInvalid({ title: 'Valid title', lineItems: [line({ id: '11111111-1111-4111-8111-111111111111' })] }, 'lineItems');
  });

  it('limits the number of line items', async () => {
    await expectInvalid({ title: 'Valid title', lineItems: Array.from({ length: 101 }, () => line()) }, 'lineItems');
  });

  it('validates priority and needed-by date', async () => {
    await expectInvalid(validPayload({ priority: 'CRITICAL' }), 'priority');
    await expectInvalid(validPayload({ neededBy: '31/12/2099' }), 'neededBy');
    await expectInvalid(validPayload({ neededBy: '2099-02-30' }), 'neededBy');
    await expectInvalid(validPayload({ neededBy: '2000-01-01' }), 'neededBy'); // in the past
  });

  it('rejects amounts that do not fit the money columns (400, not a 500)', async () => {
    const tooBig = await rita.post('/api/requisitions').send(
      validPayload({ lineItems: [line({ quantity: '999999999', unitPrice: '999999999999.99' })] }),
    );
    expect(tooBig.status).toBe(400);
    expect(tooBig.body.code).toBe('AMOUNT_TOO_LARGE');

    // each line fits, the sum does not
    const sumTooBig = await rita.post('/api/requisitions').send(
      validPayload({ lineItems: [line({ unitPrice: '999999999999.99' }), line({ unitPrice: '0.02' })] }),
    );
    expect(sumTooBig.status).toBe(400);
    expect(sumTooBig.body.code).toBe('AMOUNT_TOO_LARGE');
    expect(await prisma.requisition.count()).toBe(0);
  });

  it('rejects malformed JSON', async () => {
    const res = await rita.post('/api/requisitions').set('Content-Type', 'application/json').send('{"title":');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_JSON');
  });
});

describe('POST /api/requisitions — authentication & CSRF', () => {
  it('requires a session (401)', async () => {
    const res = await rawRequest(createApp())
      .post('/api/requisitions')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send(validPayload());
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('requires the X-Requested-With header (403 CSRF_REJECTED)', async () => {
    const res = await rawRequest(createApp()).post('/api/requisitions').send(validPayload());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_REJECTED');
  });
});
