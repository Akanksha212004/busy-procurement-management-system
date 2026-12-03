import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { FRONTEND_ORIGIN, rawRequest } from './helpers/http';

const app = createApp();
const body = { email: 'x@example.com', password: 'Whatever1' };

describe('CSRF protection on mutations', () => {
  it('rejects a POST without X-Requested-With (403 CSRF_REJECTED)', async () => {
    const res = await rawRequest(app).post('/api/auth/login').set('Origin', FRONTEND_ORIGIN).send(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_REJECTED');
  });

  it('rejects a POST from a disallowed Origin even with the header', async () => {
    const res = await rawRequest(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send(body);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CSRF_REJECTED');
  });

  it('accepts a POST from the allowed Origin with the header (reaches the handler)', async () => {
    const res = await rawRequest(app)
      .post('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send(body);
    expect(res.status).toBe(401); // unknown user, but it got past CSRF
  });

  it('does not apply to GET requests', async () => {
    const res = await rawRequest(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.status).toBe(200);
  });
});

describe('CORS', () => {
  it('answers the preflight for the frontend origin with credentials and exact origin', async () => {
    const res = await rawRequest(app)
      .options('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-requested-with');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(FRONTEND_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-allow-headers']).toMatch(/x-requested-with/i);
  });

  it('does not grant CORS to an unknown origin and never uses a wildcard', async () => {
    const res = await rawRequest(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    expect(res.headers['access-control-allow-credentials']).toBeUndefined();
  });
});

describe('error envelope', () => {
  it('returns a JSON 404 in the ApiErrorPayload shape for unknown routes', async () => {
    const res = await rawRequest(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', status: 404 });
    expect(res.body.message).toEqual(expect.any(String));
  });

  it('returns 400 INVALID_JSON for a malformed body', async () => {
    const res = await rawRequest(app)
      .post('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_JSON');
  });

  it('returns 413 for an oversized body', async () => {
    const res = await rawRequest(app)
      .post('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: 'a@b.co', password: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('Cache-Control on auth responses', () => {
  it('marks /api/auth responses no-store (success, validation error and 401)', async () => {
    const unauth = await rawRequest(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);
    expect(unauth.headers['cache-control']).toBe('no-store');

    const invalid = await rawRequest(app)
      .post('/api/auth/login')
      .set('Origin', FRONTEND_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({});
    expect(invalid.status).toBe(400);
    expect(invalid.headers['cache-control']).toBe('no-store');

    const logout = await rawRequest(app)
      .post('/api/auth/logout')
      .set('Origin', FRONTEND_ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(logout.status).toBe(200);
    expect(logout.headers['cache-control']).toBe('no-store');
  });
});
