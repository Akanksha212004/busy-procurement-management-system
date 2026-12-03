import type { RequestHandler } from 'express';
import type { UserRole } from '../generated/prisma/client';
import { env } from '../config/env';
import { findSafeUserById } from '../services/user.service';
import { verifySessionToken } from '../services/token.service';
import { clearSessionCookie } from '../utils/cookies';
import { AppError } from '../utils/errors';

/**
 * Requires a valid session cookie and loads the CURRENT user from the database.
 * Sets `req.user`. Responds 401 for a missing, invalid, expired or orphaned session.
 */
export const authenticate: RequestHandler = async (req, res, next) => {
  const token: unknown = req.cookies?.[env.COOKIE_NAME];
  if (typeof token !== 'string' || token.length === 0) {
    return next(AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.'));
  }

  const claims = verifySessionToken(token);
  const user = claims ? await findSafeUserById(claims.userId) : null;
  if (!user) {
    clearSessionCookie(res); // drop the dead cookie so the browser stops sending it
    return next(AppError.unauthorized('INVALID_SESSION', 'Your session is invalid or has expired.'));
  }

  req.user = user;
  next();
};

/** Must run after `authenticate`. Responds 403 when the user's role is not allowed. */
export function requireRole(...allowed: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      return next(AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.'));
    }
    if (!allowed.includes(req.user.role)) {
      return next(
        AppError.forbidden('FORBIDDEN', `This action requires the ${allowed.join(' or ')} role.`),
      );
    }
    next();
  };
}
