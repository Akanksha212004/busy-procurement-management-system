import { describe, expect, it } from 'vitest';
import { EnvValidationError, parseEnv } from '../src/config/env';
import { baseCookieOptions } from '../src/utils/cookies';

const validEnv = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  FRONTEND_ORIGIN: 'http://localhost:3000',
};

describe('environment validation', () => {
  it('accepts a minimal valid configuration and applies safe defaults', () => {
    const env = parseEnv(validEnv);
    expect(env.PORT).toBe(4000);
    expect(env.COOKIE_SAMESITE).toBe('lax');
    expect(env.COOKIE_SECURE).toBe(false); // development default
    expect(env.FRONTEND_ORIGIN).toEqual(['http://localhost:3000']);
  });

  it('defaults COOKIE_SECURE to true in production', () => {
    expect(parseEnv({ ...validEnv, NODE_ENV: 'production' }).COOKIE_SECURE).toBe(true);
  });

  it.each([
    ['missing DATABASE_URL', { ...validEnv, DATABASE_URL: undefined }, 'DATABASE_URL'],
    ['missing JWT_SECRET', { ...validEnv, JWT_SECRET: undefined }, 'JWT_SECRET'],
    ['short JWT_SECRET', { ...validEnv, JWT_SECRET: 'short' }, 'JWT_SECRET'],
    ['wildcard origin', { ...validEnv, FRONTEND_ORIGIN: '*' }, 'FRONTEND_ORIGIN'],
    ['origin with path', { ...validEnv, FRONTEND_ORIGIN: 'http://localhost:3000/app' }, 'FRONTEND_ORIGIN'],
    ['origin with trailing slash', { ...validEnv, FRONTEND_ORIGIN: 'http://localhost:3000/' }, 'FRONTEND_ORIGIN'],
    ['non-postgres URL', { ...validEnv, DATABASE_URL: 'mysql://x' }, 'DATABASE_URL'],
    ['sslmode in DATABASE_URL (would override DATABASE_SSL)', { ...validEnv, DATABASE_URL: 'postgresql://u:p@h:6543/db?sslmode=require' }, 'DATABASE_URL'],
    ['sslmode among other DATABASE_URL params', { ...validEnv, DATABASE_URL: 'postgresql://u:p@h:6543/db?connect_timeout=5&sslmode=disable' }, 'DATABASE_URL'],
    ['SameSite=None without Secure', { ...validEnv, COOKIE_SAMESITE: 'none' }, 'COOKIE_SECURE'],
    ['insecure cookies in production', { ...validEnv, NODE_ENV: 'production', COOKIE_SECURE: 'false' }, 'COOKIE_SECURE'],
    ['weak bcrypt cost in production', { ...validEnv, NODE_ENV: 'production', BCRYPT_ROUNDS: '4' }, 'BCRYPT_ROUNDS'],
  ])('rejects %s and names the variable', (_label, raw, variable) => {
    expect(() => parseEnv(raw)).toThrow(EnvValidationError);
    expect(() => parseEnv(raw)).toThrow(variable);
  });

  it('never echoes secret values in the error message', () => {
    try {
      parseEnv({ ...validEnv, JWT_SECRET: 'too-short-secret' });
    } catch (error) {
      expect((error as Error).message).not.toContain('too-short-secret');
    }
  });

  it('accepts SameSite=None with Secure and multiple origins', () => {
    const env = parseEnv({
      ...validEnv,
      COOKIE_SAMESITE: 'none',
      COOKIE_SECURE: 'true',
      FRONTEND_ORIGIN: 'https://a.vercel.app, https://b.example.com',
    });
    expect(env.FRONTEND_ORIGIN).toEqual(['https://a.vercel.app', 'https://b.example.com']);
  });
});

describe('cookie attributes', () => {
  it('local development: HttpOnly, Lax, not Secure', () => {
    expect(baseCookieOptions({ secure: false, sameSite: 'lax' })).toEqual({
      httpOnly: true, secure: false, sameSite: 'lax', path: '/',
    });
  });

  it('production cross-site: HttpOnly, Secure, SameSite=None, optional Domain', () => {
    expect(baseCookieOptions({ secure: true, sameSite: 'none', domain: '.example.com' })).toEqual({
      httpOnly: true, secure: true, sameSite: 'none', path: '/', domain: '.example.com',
    });
  });
});
