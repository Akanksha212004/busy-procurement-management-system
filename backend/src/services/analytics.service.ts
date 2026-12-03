import { Prisma } from '../generated/prisma/client';
import type { RequisitionStatus } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import type { SpendQuery, StatusDistributionQuery, TrendsQuery } from '../schemas/analytics.schema';
import { moneyToNumber } from '../utils/money';
import { visibleTo } from './requisition.service';
import { decimalText, visibleSql } from './scope';
import type { AuthenticatedUser } from './user.service';

/**
 * Analytics are computed in PostgreSQL on every request (no mock data, no cache) and are ALWAYS limited to the
 * requisitions the caller may see: requesters get their own numbers, approvers get everything non-draft plus their
 * own. Weeks are calendar weeks starting Monday, in UTC.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** Monday 00:00 UTC of the week containing `date`, as YYYY-MM-DD. */
export function weekStartUtc(date: Date): string {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const sinceMonday = (date.getUTCDay() + 6) % 7; // Mon=0 ... Sun=6
  return new Date(midnight - sinceMonday * DAY_MS).toISOString().slice(0, 10);
}

/** The `weeks` Monday dates ending with the week containing `now`, oldest first. */
export function weekWindow(now: Date, weeks: number): string[] {
  const currentMs = Date.parse(`${weekStartUtc(now)}T00:00:00.000Z`);
  return Array.from({ length: weeks }, (_, i) => new Date(currentMs - (weeks - 1 - i) * WEEK_MS).toISOString().slice(0, 10));
}

const addDays = (isoDate: string, days: number): string => new Date(Date.parse(`${isoDate}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** SQL: the Monday (YYYY-MM-DD) of the week a timestamptz column falls in, in UTC. */
const weekBucket = (column: Prisma.Sql): Prisma.Sql => Prisma.sql`to_char(date_trunc('week', ${column} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`;

/* -------------------------------------------------------------------------- */
/* Weekly requisition / approval trends                                        */
/* -------------------------------------------------------------------------- */

export interface TrendPoint {
  /** Monday of the week, YYYY-MM-DD (UTC). */
  weekStart: string;
  /** Sunday of the week, YYYY-MM-DD. */
  weekEnd: string;
  /** Requisitions created that week (any status, including later-archived drafts). */
  created: number;
  /** Requisitions submitted for approval that week. */
  submitted: number;
  /** Total value of the requisitions submitted that week. */
  submittedAmount: number;
  /** Approval decisions recorded that week (from the append-only audit trail). */
  approved: number;
  rejected: number;
}

export interface TrendsResult {
  weeks: number;
  timezone: 'UTC';
  from: string;
  to: string;
  points: TrendPoint[];
  totals: Omit<TrendPoint, 'weekStart' | 'weekEnd'>;
}

export async function getTrends(user: AuthenticatedUser, query: TrendsQuery, now: Date = new Date()): Promise<TrendsResult> {
  const window = weekWindow(now, query.weeks);
  const start = window[0] as string;
  const scope = visibleSql(user);
  // Lower bound compared as a timestamptz, so the index-friendly raw column is used (no function on the column).
  const since = Prisma.sql`${start}::timestamp AT TIME ZONE 'UTC'`;

  const [created, submitted, decisions] = await Promise.all([
    prisma.$queryRaw<Array<{ week: string; n: number }>>(Prisma.sql`
      SELECT ${weekBucket(Prisma.sql`r."created_at"`)} AS week, COUNT(*)::int AS n
      FROM "requisitions" r
      WHERE ${scope} AND r."created_at" >= ${since}
      GROUP BY 1`),
    prisma.$queryRaw<Array<{ week: string; n: number; amount: string }>>(Prisma.sql`
      SELECT ${weekBucket(Prisma.sql`r."submitted_at"`)} AS week, COUNT(*)::int AS n, COALESCE(SUM(r."total_amount"), 0)::text AS amount
      FROM "requisitions" r
      WHERE ${scope} AND r."submitted_at" IS NOT NULL AND r."submitted_at" >= ${since}
      GROUP BY 1`),
    prisma.$queryRaw<Array<{ week: string; event_type: 'APPROVED' | 'REJECTED'; n: number }>>(Prisma.sql`
      SELECT ${weekBucket(Prisma.sql`e."created_at"`)} AS week, e."event_type"::text AS event_type, COUNT(*)::int AS n
      FROM "requisition_audit_events" e
      JOIN "requisitions" r ON r."id" = e."requisition_id"
      WHERE ${scope} AND e."event_type" IN ('APPROVED', 'REJECTED') AND e."created_at" >= ${since}
      GROUP BY 1, 2`),
  ]);

  const createdBy = new Map(created.map((row) => [row.week, row.n]));
  const submittedBy = new Map(submitted.map((row) => [row.week, row]));
  const decisionBy = new Map(decisions.map((row) => [`${row.week}|${row.event_type}`, row.n]));

  const points = window.map<TrendPoint>((weekStart) => {
    const sub = submittedBy.get(weekStart);
    return {
      weekStart,
      weekEnd: addDays(weekStart, 6),
      created: createdBy.get(weekStart) ?? 0,
      submitted: sub?.n ?? 0,
      submittedAmount: moneyToNumber(decimalText(sub?.amount)),
      approved: decisionBy.get(`${weekStart}|APPROVED`) ?? 0,
      rejected: decisionBy.get(`${weekStart}|REJECTED`) ?? 0,
    };
  });

  const sum = (pick: (p: TrendPoint) => number) => points.reduce((acc, p) => acc + pick(p), 0);
  const totalAmount = submitted.reduce((acc, row) => acc.plus(decimalText(row.amount)), new Prisma.Decimal(0));
  return {
    weeks: query.weeks,
    timezone: 'UTC',
    from: start,
    to: addDays(window[window.length - 1] as string, 6),
    points,
    totals: {
      created: sum((p) => p.created),
      submitted: sum((p) => p.submitted),
      submittedAmount: moneyToNumber(totalAmount),
      approved: sum((p) => p.approved),
      rejected: sum((p) => p.rejected),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Status distribution                                                         */
/* -------------------------------------------------------------------------- */

export const ALL_STATUSES: readonly RequisitionStatus[] = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED'];

export interface StatusBucket {
  status: RequisitionStatus;
  count: number;
  totalAmount: number;
  /** Share of all counted requisitions, 0-100 with one decimal (0 when there are none). */
  percentage: number;
}

export interface StatusDistribution {
  archived: StatusDistributionQuery['archived'];
  total: number;
  totalAmount: number;
  /** Always one entry per status, in lifecycle order, zero-filled. */
  items: StatusBucket[];
}

export async function getStatusDistribution(user: AuthenticatedUser, query: StatusDistributionQuery): Promise<StatusDistribution> {
  const and: Prisma.RequisitionWhereInput[] = [visibleTo(user)];
  if (query.archived === 'active') and.push({ archivedAt: null });
  if (query.archived === 'archived') and.push({ archivedAt: { not: null } });

  const groups = await prisma.requisition.groupBy({
    by: ['status'],
    where: { AND: and },
    _count: { _all: true },
    _sum: { totalAmount: true },
  });
  const byStatus = new Map(groups.map((g) => [g.status, g]));
  const total = groups.reduce((acc, g) => acc + g._count._all, 0);
  const totalAmount = groups.reduce((acc, g) => acc.plus(g._sum.totalAmount ?? 0), new Prisma.Decimal(0));

  return {
    archived: query.archived,
    total,
    totalAmount: moneyToNumber(totalAmount),
    items: ALL_STATUSES.map((status) => {
      const group = byStatus.get(status);
      const count = group?._count._all ?? 0;
      return {
        status,
        count,
        totalAmount: moneyToNumber(group?._sum.totalAmount ?? new Prisma.Decimal(0)),
        percentage: total === 0 ? 0 : Math.round((count / total) * 1000) / 10,
      };
    }),
  };
}

/* -------------------------------------------------------------------------- */
/* Procurement spend                                                           */
/* -------------------------------------------------------------------------- */

export interface SpendWeek {
  weekStart: string;
  weekEnd: string;
  orders: number;
  /** Value of the requisitions ordered that week. */
  committed: number;
}

export interface SpendGroup {
  /** Department / vendor name; "Unspecified" when it was left blank. */
  name: string;
  orders: number;
  committed: number;
}

export interface SpendResult {
  weeks: number;
  timezone: 'UTC';
  from: string;
  to: string;
  summary: {
    /** Number of requisitions ordered in the window (still open or already fully received). */
    orders: number;
    /** Sum of their totals = what was committed to vendors. */
    committed: number;
    /** Value of goods received so far; received + outstanding always equals committed exactly. */
    received: number;
    /** Value still to be delivered. */
    outstanding: number;
  };
  weekly: SpendWeek[];
  byDepartment: SpendGroup[];
  byVendor: SpendGroup[];
}

const UNSPECIFIED = 'Unspecified';

/**
 * Spend = requisitions ORDERED or RECEIVED whose order date falls in the window. Drafts, submitted, approved and
 * rejected requisitions are intentions, not spend, so they never count.
 */
export async function getSpend(user: AuthenticatedUser, query: SpendQuery, now: Date = new Date()): Promise<SpendResult> {
  const window = weekWindow(now, query.weeks);
  const start = window[0] as string;
  const scope = visibleSql(user);
  const since = Prisma.sql`${start}::timestamp AT TIME ZONE 'UTC'`;
  const where: Prisma.RequisitionWhereInput = {
    AND: [visibleTo(user), { status: { in: ['ORDERED', 'RECEIVED'] }, archivedAt: null, orderedAt: { gte: new Date(`${start}T00:00:00.000Z`) } }],
  };

  const [weekly, summaryRows, departments, vendors] = await Promise.all([
    prisma.$queryRaw<Array<{ week: string; n: number; amount: string }>>(Prisma.sql`
      SELECT ${weekBucket(Prisma.sql`r."ordered_at"`)} AS week, COUNT(*)::int AS n, COALESCE(SUM(r."total_amount"), 0)::text AS amount
      FROM "requisitions" r
      WHERE ${scope} AND r."status" IN ('ORDERED', 'RECEIVED') AND r."archived_at" IS NULL AND r."ordered_at" >= ${since}
      GROUP BY 1`),
    // received = sum of rounded per-line received value; outstanding = lineTotal - received (exact, additive).
    prisma.$queryRaw<Array<{ orders: number; committed: string; received: string }>>(Prisma.sql`
      SELECT COUNT(DISTINCT r."id")::int AS orders,
             COALESCE(SUM(li."line_total"), 0)::text AS committed,
             COALESCE(SUM(ROUND(li."received_quantity" * li."unit_price", 2)), 0)::text AS received
      FROM "requisitions" r
      JOIN "requisition_line_items" li ON li."requisition_id" = r."id"
      WHERE ${scope} AND r."status" IN ('ORDERED', 'RECEIVED') AND r."archived_at" IS NULL AND r."ordered_at" >= ${since}`),
    prisma.requisition.groupBy({
      by: ['department'],
      where,
      _count: { _all: true },
      _sum: { totalAmount: true },
      orderBy: [{ _sum: { totalAmount: 'desc' } }, { department: 'asc' }],
      take: query.top,
    }),
    prisma.requisition.groupBy({
      by: ['vendorName'],
      where,
      _count: { _all: true },
      _sum: { totalAmount: true },
      orderBy: [{ _sum: { totalAmount: 'desc' } }, { vendorName: 'asc' }],
      take: query.top,
    }),
  ]);

  const weeklyBy = new Map(weekly.map((row) => [row.week, row]));
  const committed = decimalText(summaryRows[0]?.committed);
  const received = decimalText(summaryRows[0]?.received);

  return {
    weeks: query.weeks,
    timezone: 'UTC',
    from: start,
    to: addDays(window[window.length - 1] as string, 6),
    summary: {
      orders: summaryRows[0]?.orders ?? 0,
      committed: moneyToNumber(committed),
      received: moneyToNumber(received),
      outstanding: moneyToNumber(committed.minus(received)),
    },
    weekly: window.map((weekStart) => {
      const row = weeklyBy.get(weekStart);
      return { weekStart, weekEnd: addDays(weekStart, 6), orders: row?.n ?? 0, committed: moneyToNumber(decimalText(row?.amount)) };
    }),
    byDepartment: departments.map((g) => ({
      name: g.department || UNSPECIFIED,
      orders: g._count._all,
      committed: moneyToNumber(g._sum.totalAmount ?? new Prisma.Decimal(0)),
    })),
    byVendor: vendors.map((g) => ({
      name: g.vendorName || UNSPECIFIED,
      orders: g._count._all,
      committed: moneyToNumber(g._sum.totalAmount ?? new Prisma.Decimal(0)),
    })),
  };
}
