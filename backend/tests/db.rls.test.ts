import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Supabase Data API lockdown (row level security)', () => {
  it('has RLS enabled on users, with no policies (deny-by-default for anon/authenticated)', async () => {
    const rls = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
      SELECT relrowsecurity FROM pg_class
      WHERE relname = 'users' AND relnamespace = 'public'::regnamespace`;
    expect(rls[0]?.relrowsecurity).toBe(true);

    const policies = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT count(*) AS count FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users'`;
    expect(Number(policies[0]?.count)).toBe(0);
  });

  it('does not block the API itself (the connecting role owns the table)', async () => {
    await expect(prisma.user.count()).resolves.toBeTypeOf('number');
  });
});
