import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const booleanString = z
  .enum(['true', 'false'], { error: 'must be "true" or "false"' })
  .transform((value) => value === 'true');

/** Parse "a,b" into normalised origins and reject wildcards / paths. */
const originList = z
  .string()
  .min(1, 'is required')
  .transform((value, ctx) => {
    const origins: string[] = [];
    for (const raw of value.split(',').map((part) => part.trim()).filter(Boolean)) {
      if (raw === '*') {
        ctx.addIssue({ code: 'custom', message: 'wildcard origins are not allowed with credentialed CORS' });
        return z.NEVER;
      }
      try {
        const url = new URL(raw);
        if (!['http:', 'https:'].includes(url.protocol) || url.origin !== raw) {
          throw new Error('not an origin');
        }
        origins.push(url.origin);
      } catch {
        ctx.addIssue({
          code: 'custom',
          message: `"${raw}" must be an exact origin such as https://app.example.com (no path or trailing slash)`,
        });
        return z.NEVER;
      }
    }
    if (origins.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'must contain at least one origin' });
      return z.NEVER;
    }
    return origins;
  });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    DATABASE_URL: z
      .string()
      .min(1, 'is required')
      .refine((v) => /^postgres(ql)?:\/\//.test(v), 'must be a postgresql:// connection string')
      // node-postgres lets `sslmode=` in the URL override the `ssl` option (it resolves to strict
      // verify-full), silently ignoring DATABASE_SSL and breaking Supabase poolers.
      .refine((v) => !/[?&]sslmode=/i.test(v), 'must not contain sslmode=; set DATABASE_SSL instead'),
    DIRECT_URL: z.string().optional(),
    DATABASE_SSL: z.enum(['disable', 'require', 'verify']).default('disable'),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(50).default(5),

    JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_ISSUER: z.string().min(1).default('procurement-api'),
    SESSION_TTL_HOURS: z.coerce.number().positive().max(24 * 30).default(12),
    REMEMBER_ME_TTL_DAYS: z.coerce.number().positive().max(90).default(7),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    ALLOW_PUBLIC_REGISTRATION: booleanString.default(true),

    COOKIE_NAME: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/, 'may only contain letters, digits, "_" and "-"')
      .default('procurement_session'),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_SECURE: booleanString.optional(),
    COOKIE_DOMAIN: z.string().optional(),

    FRONTEND_ORIGIN: originList,
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),

    RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(1).default(20),
    RATE_LIMIT_AUTH_WINDOW_MINUTES: z.coerce.number().positive().default(15),
    // CSV exports (Module 5): requests per user per window.
    RATE_LIMIT_EXPORT_MAX: z.coerce.number().int().min(1).default(30),
    RATE_LIMIT_EXPORT_WINDOW_MINUTES: z.coerce.number().positive().default(15),
  })
  .transform((value) => ({
    ...value,
    COOKIE_SECURE: value.COOKIE_SECURE ?? value.NODE_ENV === 'production',
    COOKIE_DOMAIN: value.COOKIE_DOMAIN?.trim() || undefined,
  }))
  .superRefine((value, ctx) => {
    if (value.COOKIE_SAMESITE === 'none' && !value.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'must be true when COOKIE_SAMESITE=none (browsers reject insecure SameSite=None cookies)',
      });
    }
    if (value.NODE_ENV === 'production') {
      if (!value.COOKIE_SECURE) {
        ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'must be true in production' });
      }
      if (value.BCRYPT_ROUNDS < 10) {
        ctx.addIssue({ code: 'custom', path: ['BCRYPT_ROUNDS'], message: 'must be at least 10 in production' });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

/** Validate a raw environment object. Reports variable names and reasons, never values. */
export function parseEnv(raw: NodeJS.ProcessEnv | Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }
  return result.data;
}

export const env: Env = parseEnv(process.env);
