import supertest from 'supertest';
import type { Express } from 'express';

export const FRONTEND_ORIGIN = 'http://localhost:3000';

/** A supertest client that behaves like the real frontend (Origin + X-Requested-With on mutations). */
export function browserClient(app: Express) {
  const agent = supertest.agent(app);
  const withHeaders = (req: supertest.Test, mutate: boolean) => {
    req.set('Origin', FRONTEND_ORIGIN);
    if (mutate) req.set('X-Requested-With', 'XMLHttpRequest');
    return req;
  };
  return {
    get: (url: string) => withHeaders(agent.get(url), false),
    post: (url: string) => withHeaders(agent.post(url), true),
    put: (url: string) => withHeaders(agent.put(url), true),
    patch: (url: string) => withHeaders(agent.patch(url), true),
  };
}

/** Stateless request helpers (no cookie jar). */
export function rawRequest(app: Express) {
  return supertest(app);
}

export function setCookieHeaders(res: supertest.Response): string[] {
  const header = res.headers['set-cookie'] as string[] | string | undefined;
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

export function findSetCookie(res: supertest.Response, name: string): string | undefined {
  return setCookieHeaders(res).find((cookie) => cookie.startsWith(`${name}=`));
}
