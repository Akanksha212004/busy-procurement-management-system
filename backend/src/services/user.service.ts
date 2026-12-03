import { Prisma } from '../generated/prisma/client';
import type { UserRole } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';

/**
 * Explicit column list used everywhere a user is loaded for the request
 * lifecycle. `passwordHash` is deliberately absent: only the login path asks
 * for it, so it cannot leak through a serializer mistake.
 */
export const safeUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: true,
  approvalLimit: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export type AuthenticatedUser = Prisma.UserGetPayload<{ select: typeof safeUserSelect }>;

/** Shape returned to the frontend (`User` in src/types/auth.ts). */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: UserRole;
  /** Always present (empty string when none was set). */
  department: string;
  /** Present only for APPROVER. Sent as a JSON number because the frontend types it as `number`. */
  approvalLimit?: number;
  createdAt: string;
}

export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function toPublicUser(user: AuthenticatedUser): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    initials: initialsFor(user.name),
    role: user.role,
    department: user.department,
    // Omit (not null) for requesters: the frontend treats `undefined` as "no limit shown".
    ...(user.role === 'APPROVER' && user.approvalLimit !== null
      ? { approvalLimit: user.approvalLimit.toNumber() }
      : {}),
    createdAt: user.createdAt.toISOString(),
  };
}

export async function findSafeUserById(id: string): Promise<AuthenticatedUser | null> {
  return prisma.user.findUnique({ where: { id }, select: safeUserSelect });
}
