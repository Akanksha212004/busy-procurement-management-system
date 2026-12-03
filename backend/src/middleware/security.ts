import cors from 'cors';
import helmet from 'helmet';
import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

export const securityHeaders: RequestHandler = helmet();

/** Exact-origin allowlist with credentials. Never a wildcard. */
export const corsMiddleware: RequestHandler = cors({
  origin(origin, callback) {
    // Requests without an Origin header (curl, server-to-server) are not browser CORS requests.
    if (!origin || env.FRONTEND_ORIGIN.includes(origin)) {
      callback(null, true);
    } else {
      callback(null, false); // no CORS headers => the browser blocks the response
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Requested-With'],
  maxAge: 600,
});

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence for cookie-authenticated mutations (the contract in the
 * frontend README): the frontend sends `X-Requested-With: XMLHttpRequest` on
 * every non-GET request. We require it, and if a browser supplies an `Origin`
 * header it must be on the allowlist. A cross-site form post cannot set a
 * custom header, and a cross-site fetch would need a CORS preflight we refuse.
 */
export const csrfProtection: RequestHandler = (req, _res, next) => {
  if (!UNSAFE_METHODS.has(req.method)) return next();

  if (req.header('X-Requested-With') !== 'XMLHttpRequest') {
    return next(AppError.forbidden('CSRF_REJECTED', 'Missing required X-Requested-With header.'));
  }
  const origin = req.header('Origin');
  if (origin && !env.FRONTEND_ORIGIN.includes(origin)) {
    return next(AppError.forbidden('CSRF_REJECTED', 'Request origin is not allowed.'));
  }
  next();
};

/**
 * Responses carrying session or user data must never be stored by a browser
 * cache or intermediary (shared computers, back-button, proxies).
 */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};
