import jwt from 'jsonwebtoken';
import { env } from '../config/env';

export interface SessionClaims {
  userId: string;
  expiresAt: Date;
}

/**
 * The token carries only the user id. Role and approval limit are re-read from
 * the database on every request, so a demotion or limit change takes effect
 * immediately and can never be forged by editing a token.
 */
export function signSessionToken(userId: string, ttlSeconds: number): SessionClaims & { token: string } {
  const token = jwt.sign({}, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    issuer: env.JWT_ISSUER,
    expiresIn: ttlSeconds,
  });
  return { token, userId, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
}

/** Returns null for any invalid, expired, tampered or foreign token. */
export function verifySessionToken(token: string): SessionClaims | null {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: env.JWT_ISSUER,
    });
    if (typeof payload === 'string' || !payload.sub || typeof payload.exp !== 'number') {
      return null;
    }
    return { userId: payload.sub, expiresAt: new Date(payload.exp * 1000) };
  } catch {
    return null;
  }
}
