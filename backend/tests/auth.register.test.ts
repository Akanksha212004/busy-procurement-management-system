import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { browserClient, findSetCookie } from './helpers/http';
import { makeRequester, resetDatabase } from './helpers/db';

const app = createApp();
const valid = { name: 'Rita Requester', email: 'rita@example.com', password: 'Str0ngPassword' };

beforeEach(resetDatabase);

describe('POST /api/auth/register', () => {
  it('creates a REQUESTER, signs them in, and never returns the password hash', async () => {
    const res = await browserClient(app).post('/api/auth/register').send(valid);

    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({
      name: 'Rita Requester',
      email: 'rita@example.com',
      initials: 'RR',
      role: 'REQUESTER',
    });
    expect(res.body.data.user).not.toHaveProperty('approvalLimit');
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|\$2[aby]\$/);

    const cookie = findSetCookie(res, 'procurement_session');
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/HttpOnly/i);
  });

  it('stores a bcrypt hash, not the plaintext password', async () => {
    await browserClient(app).post('/api/auth/register').send(valid);
    const row = await prisma.user.findUniqueOrThrow({ where: { email: 'rita@example.com' } });
    expect(row.passwordHash).not.toContain(valid.password);
    expect(row.passwordHash).toMatch(/^\$2[aby]\$\d{2}\$.{53}$/);
  });

  it('normalises the email (trim + lowercase)', async () => {
    const res = await browserClient(app)
      .post('/api/auth/register')
      .send({ ...valid, email: '  Rita@Example.COM ' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.email).toBe('rita@example.com');
  });

  it('rejects a duplicate email with 409, case-insensitively', async () => {
    await makeRequester('rita@example.com');
    const res = await browserClient(app)
      .post('/api/auth/register')
      .send({ ...valid, email: 'RITA@example.com' });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_ALREADY_REGISTERED');
    expect(await prisma.user.count()).toBe(1);
  });

  it('lets only one of two simultaneous registrations for the same email win', async () => {
    const client = browserClient(app);
    const results = await Promise.all([
      client.post('/api/auth/register').send(valid),
      browserClient(app).post('/api/auth/register').send(valid),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.user.count()).toBe(1);
  });

  it.each([
    ['role', { role: 'APPROVER' }],
    ['approvalLimit', { approvalLimit: '1000000' }],
    ['role and approvalLimit', { role: 'APPROVER', approvalLimit: '999999.99' }],
  ])('refuses self-assignment of privileged fields (%s) and creates nothing', async (_label, extra) => {
    const res = await browserClient(app)
      .post('/api/auth/register')
      .send({ ...valid, ...extra });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body.details)).toEqual(expect.arrayContaining(Object.keys(extra)));
    expect(await prisma.user.count()).toBe(0);
  });

  it.each([
    ['too short', 'Ab1'],
    ['no uppercase', 'alllowercase1'],
    ['no lowercase', 'ALLUPPERCASE1'],
    ['no digit', 'NoDigitsHere'],
    ['over 72 bytes', 'Aa1' + 'x'.repeat(80)],
  ])('rejects a weak password (%s) with field-level details', async (_label, password) => {
    const res = await browserClient(app).post('/api/auth/register').send({ ...valid, password });
    expect(res.status).toBe(400);
    expect(res.body.details.password.length).toBeGreaterThan(0);
  });

  it('rejects invalid email and missing name', async () => {
    const res = await browserClient(app)
      .post('/api/auth/register')
      .send({ email: 'not-an-email', password: valid.password });
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('email');
    expect(res.body.details).toHaveProperty('name');
  });
});
