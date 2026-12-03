import type { CookieOptions, Response } from 'express';
import { env } from '../config/env';

interface CookieConfig {
  secure: boolean;
  sameSite: 'lax' | 'strict' | 'none';
  domain?: string | undefined;
}

/**
 * Attributes shared by set and clear. A cookie is only removed by the browser
 * when Path/Domain/SameSite/Secure on the clearing header match the original.
 */
export function baseCookieOptions(config: CookieConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: config.secure,
    sameSite: config.sameSite,
    path: '/',
    ...(config.domain ? { domain: config.domain } : {}),
  };
}

const defaultConfig: CookieConfig = {
  secure: env.COOKIE_SECURE,
  sameSite: env.COOKIE_SAMESITE,
  domain: env.COOKIE_DOMAIN,
};

/** `maxAgeMs` undefined => browser-session cookie (no Max-Age / Expires). */
export function setSessionCookie(
  res: Response,
  token: string,
  maxAgeMs: number | undefined,
  config: CookieConfig = defaultConfig,
): void {
  res.cookie(env.COOKIE_NAME, token, {
    ...baseCookieOptions(config),
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  });
}

export function clearSessionCookie(res: Response, config: CookieConfig = defaultConfig): void {
  res.clearCookie(env.COOKIE_NAME, baseCookieOptions(config));
}
