import type { RequestHandler } from 'express';
import * as authService from '../services/auth.service';
import { toPublicUser } from '../services/user.service';
import type { LoginInput, RegisterInput } from '../schemas/auth.schema';
import { clearSessionCookie, setSessionCookie } from '../utils/cookies';
import { AppError } from '../utils/errors';
import { sendSuccess } from '../utils/response';

export const register: RequestHandler = async (req, res) => {
  const session = await authService.registerRequester(req.body as RegisterInput);
  setSessionCookie(res, session.token, session.cookieMaxAgeMs);
  sendSuccess(
    req,
    res,
    { user: toPublicUser(session.user), expiresAt: session.expiresAt.toISOString() },
    { status: 201, message: 'Account created.' },
  );
};

export const login: RequestHandler = async (req, res) => {
  const session = await authService.login(req.body as LoginInput);
  setSessionCookie(res, session.token, session.cookieMaxAgeMs);
  sendSuccess(req, res, { user: toPublicUser(session.user), expiresAt: session.expiresAt.toISOString() });
};

/** Idempotent: clears the cookie whether or not a session existed. */
export const logout: RequestHandler = (req, res) => {
  clearSessionCookie(res);
  sendSuccess(req, res, { loggedOut: true });
};

export const me: RequestHandler = (req, res) => {
  if (!req.user) throw AppError.unauthorized('UNAUTHENTICATED', 'Authentication required.');
  sendSuccess(req, res, toPublicUser(req.user));
};
