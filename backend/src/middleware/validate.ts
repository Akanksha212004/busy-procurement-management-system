import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError } from '../utils/errors';
import { zodIssuesToDetails } from '../utils/zod';

/** Validate and replace `req.body` with the parsed (trimmed / normalised) value. */
export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      return next(AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', zodIssuesToDetails(result.error)));
    }
    req.body = result.data;
    next();
  };
}

/** Validate `req.params` (e.g. a UUID path segment) before any database access. */
export function validateParams<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      return next(AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', zodIssuesToDetails(result.error)));
    }
    req.params = result.data as typeof req.params;
    next();
  };
}

/**
 * Validate `req.query` and replace it with the parsed value (defaults applied, numbers coerced).
 * Express 5 exposes `req.query` as a read-only getter, so it is redefined on the instance.
 */
export function validateQuery<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query);
    if (!result.success) {
      return next(AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', zodIssuesToDetails(result.error)));
    }
    Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true, enumerable: true });
    next();
  };
}
