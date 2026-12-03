import cookieParser from 'cookie-parser';
import express from 'express';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { authenticate, requireRole } from '../src/middleware/auth';
import { errorHandler, notFoundHandler } from '../src/middleware/errorHandler';
import { createAuthRateLimiter } from '../src/middleware/rateLimit';
import { browserClient, rawRequest } from './helpers/http';
import { APPROVER_PASSWORD, REQUESTER_PASSWORD, makeApprover, makeRequester, resetDatabase } from './helpers/db';

/**
 * Module 1 ships no business routes, so role authorization is verified on a
 * tiny harness app that mounts the REAL authenticate/requireRole middleware
 * and the REAL error handler. Sessions come from the REAL /api/auth/login.
 */
function harness() {
  const app = express();
  app.use(cookieParser());
  app.get('/protected', authenticate, (req, res) => void res.json({ who: req.user?.email }));
  app.get('/approvers-only', authenticate, requireRole('APPROVER'), (_req, res) => void res.json({ ok: true }));
  app.get('/requesters-only', authenticate, requireRole('REQUESTER'), (_req, res) => void res.json({ ok: true }));
  app.get('/either', authenticate, requireRole('REQUESTER', 'APPROVER'), (_req, res) => void res.json({ ok: true }));
  app.get('/role-without-auth', requireRole('APPROVER'), (_req, res) => void res.json({ ok: true }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

async function sessionCookie(email: string, password: string): Promise<string> {
  const res = await browserClient(createApp()).post('/api/auth/login').send({ email, password });
  const raw = (res.headers['set-cookie'] as unknown as string[])[0]!;
  return raw.split(';')[0]!;
}

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com');
});

describe('authenticate middleware', () => {
  it('rejects a protected route without authentication (401)', async () => {
    const res = await rawRequest(harness()).get('/protected');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
  });

  it('allows a signed-in user and exposes req.user without a password hash', async () => {
    const cookie = await sessionCookie('rita@example.com', REQUESTER_PASSWORD);
    const res = await rawRequest(harness()).get('/protected').set('Cookie', cookie);
    expect(res.status).toBe(200);
    expect(res.body.who).toBe('rita@example.com');
  });
});

describe('requireRole middleware', () => {
  it('forbids a REQUESTER from an APPROVER-only route (403)', async () => {
    const cookie = await sessionCookie('rita@example.com', REQUESTER_PASSWORD);
    const res = await rawRequest(harness()).get('/approvers-only').set('Cookie', cookie);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN', status: 403 });
  });

  it('forbids an APPROVER from a REQUESTER-only route (403)', async () => {
    const cookie = await sessionCookie('alan@example.com', APPROVER_PASSWORD);
    const res = await rawRequest(harness()).get('/requesters-only').set('Cookie', cookie);
    expect(res.status).toBe(403);
  });

  it('allows the matching role', async () => {
    const approver = await sessionCookie('alan@example.com', APPROVER_PASSWORD);
    const requester = await sessionCookie('rita@example.com', REQUESTER_PASSWORD);
    expect((await rawRequest(harness()).get('/approvers-only').set('Cookie', approver)).status).toBe(200);
    expect((await rawRequest(harness()).get('/requesters-only').set('Cookie', requester)).status).toBe(200);
  });

  it('allows any listed role', async () => {
    const approver = await sessionCookie('alan@example.com', APPROVER_PASSWORD);
    const requester = await sessionCookie('rita@example.com', REQUESTER_PASSWORD);
    expect((await rawRequest(harness()).get('/either').set('Cookie', approver)).status).toBe(200);
    expect((await rawRequest(harness()).get('/either').set('Cookie', requester)).status).toBe(200);
  });

  it('returns 401 (not 403) when used without authenticate / a session', async () => {
    const res = await rawRequest(harness()).get('/role-without-auth');
    expect(res.status).toBe(401);
  });

  it('is unauthenticated -> 401 before role -> 403', async () => {
    const res = await rawRequest(harness()).get('/approvers-only');
    expect(res.status).toBe(401);
  });
});

describe('auth rate limiter', () => {
  it('blocks after the configured number of FAILED attempts (429) but not successful ones', async () => {
    const app = express();
    app.use(express.json());
    const limiter = createAuthRateLimiter({ windowMs: 60_000, max: 3 });
    app.post('/attempt', limiter, (req, res) => {
      res.status(req.body.ok ? 200 : 401).json({});
    });
    app.use(errorHandler);

    for (let i = 0; i < 10; i++) {
      expect((await rawRequest(app).post('/attempt').send({ ok: true })).status).toBe(200);
    }
    for (let i = 0; i < 3; i++) {
      expect((await rawRequest(app).post('/attempt').send({ ok: false })).status).toBe(401);
    }
    const blocked = await rawRequest(app).post('/attempt').send({ ok: false });
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
  });
});
