import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { AppError } from '../utils/errors';
import { zodIssuesToDetails } from '../utils/zod';

/** Matches the frontend's `ApiErrorPayload`, plus a requestId for support. */
interface ErrorBody {
  code: string;
  message: string;
  status: number;
  details?: Record<string, string[]>;
  requestId?: string;
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound('NOT_FOUND', `Route ${req.method} ${req.path} was not found.`));
};

function isBodyParserError(error: unknown): error is { status: number; type: string } {
  return typeof error === 'object' && error !== null && 'type' in error && 'status' in error;
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) return next(error);

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected error occurred.';
  let details: Record<string, string[]> | undefined;

  if (error instanceof AppError) {
    ({ status, code, message, details } = error);
  } else if (error instanceof ZodError) {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = 'Request validation failed.';
    details = zodIssuesToDetails(error);
  } else if (isBodyParserError(error) && error.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON.';
  } else if (isBodyParserError(error) && error.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request body is too large.';
  }

  if (status >= 500) {
    // Full detail goes to the logs only; clients get a generic message.
    logger.error({ err: error, requestId: req.id }, 'Unhandled error');
    if (env.NODE_ENV !== 'production' && error instanceof Error) {
      message = error.message;
    }
  }

  const body: ErrorBody = {
    code,
    message,
    status,
    ...(details ? { details } : {}),
    requestId: String(req.id),
  };
  res.status(status).json(body);
};
