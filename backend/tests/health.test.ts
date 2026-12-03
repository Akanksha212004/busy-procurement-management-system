import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { rawRequest } from './helpers/http';

describe('GET /api/health', () => {
  const app = createApp();

  it('returns 200 with an ok status in the standard envelope', async () => {
    const res = await rawRequest(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
    expect(typeof res.body.data.uptimeSeconds).toBe('number');
    expect(res.body.meta.timestamp).toEqual(expect.any(String));
    expect(res.headers['x-request-id']).toEqual(expect.any(String));
  });

  it('does not require authentication or the CSRF header (it is a GET)', async () => {
    const res = await rawRequest(app).get('/api/health');
    expect(res.status).toBe(200);
  });

  it('GET /api/health/ready reports database connectivity', async () => {
    const res = await rawRequest(app).get('/api/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ status: 'ok', database: 'up' });
  });

  it('sets security headers and hides the framework', async () => {
    const res = await rawRequest(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
