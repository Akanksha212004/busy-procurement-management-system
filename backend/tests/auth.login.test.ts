import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { browserClient, findSetCookie } from './helpers/http';
import {
  APPROVER_PASSWORD,
  REQUESTER_PASSWORD,
  makeApprover,
  makeRequester,
  resetDatabase,
} from './helpers/db';

const app = createApp();

beforeEach(async () => {
  await resetDatabase();
  await makeRequester('rita@example.com');
  await makeApprover('alan@example.com', '25000.50');
});

describe('POST /api/auth/login', () => {
  it('logs a requester in and returns the frontend User shape (no approvalLimit key)', async () => {
    const res = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'rita@example.com', password: REQUESTER_PASSWORD, rememberMe: false });

    expect(res.status).toBe(200);
    expect(res.body.data.user).toMatchObject({ email: 'rita@example.com', role: 'REQUESTER', initials: 'RR' });
    expect(res.body.data.user).not.toHaveProperty('approvalLimit');
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.expiresAt).toEqual(expect.any(String));
    // The JWT must travel only in the cookie, never in the JSON body.
    expect(JSON.stringify(res.body)).not.toMatch(/eyJ[A-Za-z0-9_-]+\./);
  });

  it('returns an approver\'s exact limit as a JSON number', async () => {
    const res = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'alan@example.com', password: APPROVER_PASSWORD, rememberMe: false });

    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('APPROVER');
    expect(res.body.data.user.approvalLimit).toBe(25000.5);
  });

  it('is case-insensitive on email', async () => {
    const res = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'RITA@Example.com', password: REQUESTER_PASSWORD });
    expect(res.status).toBe(200);
  });

  it('sets an HttpOnly, SameSite=Lax, Path=/ session cookie with no Max-Age when rememberMe is false', async () => {
    const res = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'rita@example.com', password: REQUESTER_PASSWORD, rememberMe: false });

    const cookie = findSetCookie(res, 'procurement_session')!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toMatch(/Max-Age|Expires/i);
    expect(cookie).not.toMatch(/;\s*Secure/i); // dev/test: HTTP localhost
  });

  it('sets a persistent Max-Age (7 days) when rememberMe is true', async () => {
    const res = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'rita@example.com', password: REQUESTER_PASSWORD, rememberMe: true });

    const maxAge = /Max-Age=(\d+)/i.exec(findSetCookie(res, 'procurement_session')!);
    expect(Number(maxAge?.[1])).toBe(7 * 24 * 3600);
  });

  it('rejects a wrong password with 401 INVALID_CREDENTIALS and sets no cookie', async () => {
    const res = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'rita@example.com', password: 'WrongPassword1' });

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401, message: 'Invalid email or password.' });
    expect(findSetCookie(res, 'procurement_session')).toBeUndefined();
  });

  it('gives the identical response for an unknown email (no user enumeration)', async () => {
    const wrongPassword = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'rita@example.com', password: 'WrongPassword1' });
    const unknownEmail = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'WrongPassword1' });

    expect(unknownEmail.status).toBe(wrongPassword.status);
    expect(unknownEmail.body.code).toBe(wrongPassword.body.code);
    expect(unknownEmail.body.message).toBe(wrongPassword.body.message);
  });

  it('returns 400 with field details for malformed input', async () => {
    const res = await browserClient(app).post('/api/auth/login').send({ email: 'nope', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.details).toHaveProperty('email');
    expect(res.body.details).toHaveProperty('password');
  });

  it('does not accept a role override at login', async () => {
    const res = await browserClient(app)
      .post('/api/auth/login')
      .send({ email: 'rita@example.com', password: REQUESTER_PASSWORD, role: 'APPROVER' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('REQUESTER');
  });
});
