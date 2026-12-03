import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '../config/env';
import { PrismaClient } from '../generated/prisma/client';

function sslOption(mode: typeof env.DATABASE_SSL) {
  switch (mode) {
    case 'disable':
      return false;
    case 'require':
      // Encrypted but chain not verified; typical for Supabase poolers.
      return { rejectUnauthorized: false };
    case 'verify':
      return { rejectUnauthorized: true };
  }
}

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  ssl: sslOption(env.DATABASE_SSL),
  max: env.DATABASE_POOL_MAX,
});

export const prisma = new PrismaClient({ adapter });
