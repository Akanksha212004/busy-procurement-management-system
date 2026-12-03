import { Prisma } from '../src/generated/prisma/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { resetDatabase } from './helpers/db';

const base = { name: 'Some Person', passwordHash: '$2b$04$' + 'a'.repeat(53) };

beforeEach(resetDatabase);

/** These prove the rules live in the database, not only in the application layer. */
describe('users table constraints (migration SQL)', () => {
  it('rejects an APPROVER without an approval limit', async () => {
    await expect(
      prisma.user.create({ data: { ...base, email: 'a@example.com', role: 'APPROVER', approvalLimit: null } }),
    ).rejects.toThrow(/users_approval_limit_role_chk|check constraint/i);
  });

  it('rejects a REQUESTER with an approval limit', async () => {
    await expect(
      prisma.user.create({ data: { ...base, email: 'r@example.com', role: 'REQUESTER', approvalLimit: new Prisma.Decimal('100') } }),
    ).rejects.toThrow(/users_approval_limit_role_chk|check constraint/i);
  });

  it('rejects a negative approval limit', async () => {
    await expect(
      prisma.user.create({ data: { ...base, email: 'n@example.com', role: 'APPROVER', approvalLimit: new Prisma.Decimal('-1') } }),
    ).rejects.toThrow(/users_approval_limit_role_chk|check constraint/i);
  });

  it('rejects an email that is not lowercase', async () => {
    await expect(
      prisma.user.create({ data: { ...base, email: 'Mixed@Example.com' } }),
    ).rejects.toThrow(/users_email_lowercase_chk|check constraint/i);
  });

  it('enforces unique email', async () => {
    await prisma.user.create({ data: { ...base, email: 'dup@example.com' } });
    await expect(prisma.user.create({ data: { ...base, email: 'dup@example.com' } })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('stores approval limits as exact decimals (no float drift)', async () => {
    const created = await prisma.user.create({
      data: { ...base, email: 'exact@example.com', role: 'APPROVER', approvalLimit: new Prisma.Decimal('0.10') },
    });
    const reloaded = await prisma.user.findUniqueOrThrow({ where: { id: created.id } });
    expect(reloaded.approvalLimit?.toFixed(2)).toBe('0.10');
    expect(reloaded.approvalLimit?.plus('0.20').toFixed(2)).toBe('0.30'); // 0.1 + 0.2 !== 0.3 in floats
  });

  it('applies defaults: REQUESTER role, uuid id, timestamps', async () => {
    const created = await prisma.user.create({ data: { ...base, email: 'def@example.com' } });
    expect(created.role).toBe('REQUESTER');
    expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);
  });
});
