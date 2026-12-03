import { Prisma } from '../generated/prisma/client';
import type { AuthenticatedUser } from './user.service';

/**
 * SQL twin of `visibleTo()` in requisition.service.ts, for the few aggregate queries that Prisma cannot
 * express (date_trunc buckets, column arithmetic). The table MUST be aliased `r` ("requisitions" r).
 *
 *   REQUESTER: only their own requisitions.
 *   APPROVER : their own plus everybody's non-draft requisitions (never other people's drafts).
 *
 * The user id is always a bound parameter, never string-concatenated.
 * tests/dashboard.scope.test.ts asserts that this and `visibleTo()` return exactly the same rows.
 */
export function visibleSql(user: AuthenticatedUser): Prisma.Sql {
  if (user.role === 'APPROVER') {
    return Prisma.sql`(r."requester_id" = ${user.id}::uuid OR r."status" <> 'DRAFT')`;
  }
  return Prisma.sql`r."requester_id" = ${user.id}::uuid`;
}

/** Decimal arriving from a `::text` cast in SQL, converted for the JSON envelope (same convention as elsewhere). */
export function decimalText(value: string | null | undefined): Prisma.Decimal {
  return new Prisma.Decimal(value ?? '0');
}
