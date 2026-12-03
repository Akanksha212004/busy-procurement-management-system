import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

export interface RateLimitOptions {
  windowMs: number;
  max: number;
}

/**
 * Brute-force throttle for credential endpoints. Only failed attempts
 * (status >= 400) count, so normal users are not locked out by logging in often.
 * State is in-memory: per-instance, reset on restart (see README limitations).
 */
export function createAuthRateLimiter(options: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (_req, _res, next) =>
      next(AppError.tooManyRequests('RATE_LIMITED', 'Too many failed attempts. Please try again later.')),
  });
}

export const authRateLimiter = createAuthRateLimiter({
  windowMs: Math.round(env.RATE_LIMIT_AUTH_WINDOW_MINUTES * 60 * 1000),
  max: env.RATE_LIMIT_AUTH_MAX,
});

/**
 * Throttle for CSV exports (they are the most expensive read in the API). Counts EVERY request, keyed by the
 * signed-in user (falls back to the client IP), so one account cannot hammer the database.
 * State is in-memory: per-instance, reset on restart (same limitation as the auth limiter).
 */
export function createExportRateLimiter(options: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.id ?? ipKeyGenerator(req.ip ?? 'unknown'),
    handler: (_req, _res, next) => next(AppError.tooManyRequests('RATE_LIMITED', 'Too many exports. Please try again later.')),
  });
}

export const exportRateLimiter = createExportRateLimiter({
  windowMs: Math.round(env.RATE_LIMIT_EXPORT_WINDOW_MINUTES * 60 * 1000),
  max: env.RATE_LIMIT_EXPORT_MAX,
});
