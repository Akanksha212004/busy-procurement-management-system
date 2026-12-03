import { readFileSync, existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** Minimal .env.test reader so `npm test` works without extra tooling. */
function readDotEnvTest(): Record<string, string> {
  if (!existsSync('.env.test')) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync('.env.test', 'utf8').split('\n')) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/.exec(line);
    if (match?.[1] && match[2] !== undefined) out[match[1]] = match[2];
  }
  return out;
}

const fileEnv = readDotEnvTest();
const testDatabaseUrl = process.env.TEST_DATABASE_URL ?? fileEnv.TEST_DATABASE_URL ?? '';

// globalSetup runs in the main process, which does not receive `test.env`.
process.env.TEST_DATABASE_URL = testDatabaseUrl;

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/setup/globalSetup.ts'],
    // All files share one database, so run them one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
    env: {
      NODE_ENV: 'test',
      TEST_DATABASE_URL: testDatabaseUrl,
      DATABASE_URL: testDatabaseUrl,
      // Throwaway test-only secret (not used anywhere else).
      JWT_SECRET: 'test-only-jwt-secret-0123456789-abcdefghijklmnop',
      FRONTEND_ORIGIN: 'http://localhost:3000',
      BCRYPT_ROUNDS: '4',
      LOG_LEVEL: 'silent',
      RATE_LIMIT_AUTH_MAX: '1000',
      // Module 5: high enough that no functional test trips the export throttle (it has its own test).
      RATE_LIMIT_EXPORT_MAX: '1000',
      DATABASE_SSL: 'disable',
    },
  },
});
