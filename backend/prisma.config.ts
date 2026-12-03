import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI configuration (Prisma 7).
 *
 * The CLI (migrate / db pull / studio) must use a DIRECT connection, not the
 * pgbouncer pooler, because migrations rely on session-level features.
 * Runtime queries use DATABASE_URL (see src/lib/prisma.ts).
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // Read lazily so `prisma generate` works without a database configured.
    // `||` (not `??`): an empty `DIRECT_URL=` line in .env must fall back to DATABASE_URL.
    url: process.env.DIRECT_URL || process.env.DATABASE_URL || '',
  },
});
