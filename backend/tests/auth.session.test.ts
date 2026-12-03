import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { FRONTEND_ORIGIN, browserClient, findSetCookie, rawRequest } from './helpers/http';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';

const app = createApp();
const COOKIE = 'procurement_session';
const SECRET = process.env.JWT_SECRET!;

beforeEach(resetDatabase);

describe('GET /api/auth/me', () => {
  it('returns 401 UNAUTHENTICATED without a cookie', async () => {
    const res = await rawRequest(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  });

  it('returns the signed-in user, in the { data: User } envelope', async () => {
    await makeApprover('alan@example.com', '1500.00');
    const client = browserClient(app);
    await client.post('/api/auth/login').send({ email: 'alan@example.com', password: APPROVER_PASSWORD });

    const res = await client.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ email: 'alan@example.com', role: 'APPROVER', approvalLimit: 1500 });
    expect(res.body.data).not.toHaveProperty('passwordHash');
  });

  it('rejects a garbage token and clears the cookie', async () => {
    const res = await rawRequest(app).get('/api/auth/me').set('Cookie', `${COOKIE}=not-a-jwt`);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_SESSION');
    expect(findSetCookie(res, COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('rejects a token signed with a different secret', async () => {
    const user = await makeRequester();
    const forged = jwt.sign({}, 'a-completely-different-secret-value-1234567890', {
      subject: user.id, issuer: 'procurement-api', expiresIn: 600,
    });
    const res = await rawRequest(app).get('/api/auth/me').set('Cookie', `${COOKIE}=${forged}`);
    expect(res.status).toBe(401);
  });

  it('rejects an unsigned (alg=none) token', async () => {
    const user = await makeRequester();
    const none = jwt.sign({}, '', { algorithm: 'none', subject: user.id, issuer: 'procurement-api', expiresIn: 600 });
    const res = await rawRequest(app).get('/api/auth/me').set('Cookie', `${COOKIE}=${none}`);
    expect(res.status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const user = await makeRequester();
    const expired = jwt.sign({}, SECRET, { subject: user.id, issuer: 'procurement-api', expiresIn: -10 });
    const res = await rawRequest(app).get('/api/auth/me').set('Cookie', `${COOKIE}=${expired}`);
    expect(res.status).toBe(401);
  });

  it('rejects a token with the wrong issuer', async () => {
    const user = await makeRequester();
    const wrong = jwt.sign({}, SECRET, { subject: user.id, issuer: 'someone-else', expiresIn: 600 });
    const res = await rawRequest(app).get('/api/auth/me').set('Cookie', `${COOKIE}=${wrong}`);
    expect(res.status).toBe(401);
  });

  it('rejects a valid token whose user no longer exists', async () => {
    const client = browserClient(app);
    const user = await makeRequester('gone@example.com');
    await client.post('/api/auth/login').send({ email: 'gone@example.com', password: REQUESTER_PASSWORD });
    await prisma.user.delete({ where: { id: user.id } });

    const res = await client.get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('ignores any role claim smuggled into the token: the database is authoritative', async () => {
    const user = await makeRequester();
    const escalated = jwt.sign({ role: 'APPROVER', approvalLimit: 999999999 }, SECRET, {
      subject: user.id, issuer: 'procurement-api', expiresIn: 600,
    });
    const res = await rawRequest(app).get('/api/auth/me').set('Cookie', `${COOKIE}=${escalated}`);
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe('REQUESTER');
    expect(res.body.data).not.toHaveProperty('approvalLimit');
  });
});

describe('POST /api/auth/logout', () => {
  it('clears the session cookie with matching attributes, and the session stops working', async () => {
    await makeRequester('rita@example.com');
    const client = browserClient(app);
    const login = await client.post('/api/auth/login').send({ email: 'rita@example.com', password: REQUESTER_PASSWORD });
    expect(findSetCookie(login, COOKIE)).toBeDefined();
    expect((await client.get('/api/auth/me')).status).toBe(200);

    const logout = await client.post('/api/auth/logout');
    expect(logout.status).toBe(200);
    expect(logout.body.data).toEqual({ loggedOut: true });

    const cleared = findSetCookie(logout, COOKIE)!;
    expect(cleared).toMatch(/^procurement_session=;/);
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cleared).toMatch(/Path=\//);
    expect(cleared).toMatch(/HttpOnly/i);
    expect(cleared).toMatch(/SameSite=Lax/i);

    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('is idempotent when no one is signed in', async () => {
    const res = await rawRequest(app)
      .post('/api/auth/logout')
      .set('Origin', FRONTEND_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(res.status).toBe(200);
    expect(findSetCookie(res, COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});
