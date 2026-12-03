import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client';
import { logger } from '../lib/logger';
import { prisma } from '../lib/prisma';
import type { ExportOpenCommitmentsQuery, OverdueQuery } from '../schemas/analytics.schema';
import { CSV_BOM, csvRow } from '../utils/csv';
import { AppError } from '../utils/errors';
import { computeLineTotal, moneyToNumber, sumMoney } from '../utils/money';
import { dateOnly, escapeLike, formatRequisitionNumber, summaryInclude, todayUtc, visibleTo } from './requisition.service';
import { decimalText, visibleSql } from './scope';
import type { AuthenticatedUser } from './user.service';

/**
 * Open commitment = an ORDERED, non-archived requisition. Its open lines are the ones where
 * received_quantity < quantity. "Overdue" = expected delivery date strictly before today (UTC).
 * Visibility is the same as everywhere else: requesters see their own, approvers see all non-drafts.
 */

/** Hard cap on how many requisitions one export may contain; larger exports must narrow the filters. */
export const MAX_EXPORT_REQUISITIONS = 10_000;
const EXPORT_BATCH_SIZE = 500;

/* -------------------------------------------------------------------------- */
/* Exact money helpers                                                         */
/* -------------------------------------------------------------------------- */

interface LineAmounts {
  quantity: Prisma.Decimal;
  receivedQuantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

export const isOpenLine = (line: Pick<LineAmounts, 'quantity' | 'receivedQuantity'>): boolean => line.receivedQuantity.lessThan(line.quantity);

/**
 * Value of the not-yet-received part of a line: lineTotal minus the (half-up rounded) value already received.
 * Defined as a difference so that received value + outstanding value always equals the line total exactly.
 * The SQL aggregates below use the identical formula.
 */
export function outstandingValueOf(line: LineAmounts): Prisma.Decimal {
  const received = computeLineTotal(line.receivedQuantity.toString(), line.unitPrice.toString());
  return line.lineTotal.minus(received);
}

/* -------------------------------------------------------------------------- */
/* Totals (SQL aggregate; also used by the dashboards)                         */
/* -------------------------------------------------------------------------- */

export interface CommitmentTotals {
  /** Requisitions that still have at least one open line. */
  requisitions: number;
  /** Open line items across those requisitions. */
  lines: number;
  /** Money value of everything still to be delivered. */
  outstandingValue: number;
}

export async function getCommitmentTotals(
  user: AuthenticatedUser,
  options: { overdueBefore?: string } = {},
): Promise<CommitmentTotals> {
  const overdue = options.overdueBefore
    ? Prisma.sql`AND r."expected_delivery_date" < ${options.overdueBefore}::date`
    : Prisma.empty;
  const rows = await prisma.$queryRaw<Array<{ requisitions: number; lines: number; outstanding_value: string }>>(Prisma.sql`
    SELECT COUNT(DISTINCT r."id")::int AS requisitions,
           COUNT(li."id")::int AS lines,
           COALESCE(SUM(li."line_total" - ROUND(li."received_quantity" * li."unit_price", 2)), 0)::text AS outstanding_value
    FROM "requisitions" r
    JOIN "requisition_line_items" li ON li."requisition_id" = r."id"
    WHERE ${visibleSql(user)}
      AND r."status" = 'ORDERED'
      AND r."archived_at" IS NULL
      AND li."received_quantity" < li."quantity"
      ${overdue}
  `);
  const row = rows[0];
  return {
    requisitions: row?.requisitions ?? 0,
    lines: row?.lines ?? 0,
    outstandingValue: moneyToNumber(decimalText(row?.outstanding_value)),
  };
}

/** ORDERED requisitions expected within the next `days` days (today included). Cheap count, no line join. */
export async function countDueSoon(user: AuthenticatedUser, days: number, today: string = todayUtc()): Promise<number> {
  const end = new Date(dateOnly(today).getTime() + days * 24 * 60 * 60 * 1000);
  return prisma.requisition.count({
    where: {
      AND: [
        visibleTo(user),
        { status: 'ORDERED', archivedAt: null, expectedDeliveryDate: { gte: dateOnly(today), lte: end } },
      ],
    },
  });
}

/* -------------------------------------------------------------------------- */
/* Shared filter (list + export use the exact same WHERE)                      */
/* -------------------------------------------------------------------------- */

function openCommitmentWhere(
  user: AuthenticatedUser,
  filters: Pick<ExportOpenCommitmentsQuery, 'vendor' | 'department' | 'priority'> & { overdue?: boolean | undefined },
  today: string,
): Prisma.RequisitionWhereInput {
  const and: Prisma.RequisitionWhereInput[] = [visibleTo(user), { status: 'ORDERED', archivedAt: null }];
  if (filters.overdue) and.push({ expectedDeliveryDate: { lt: dateOnly(today) } });
  if (filters.vendor) and.push({ vendorName: { contains: escapeLike(filters.vendor), mode: 'insensitive' } });
  if (filters.department) and.push({ department: { equals: escapeLike(filters.department), mode: 'insensitive' } });
  if (filters.priority) and.push({ priority: filters.priority });
  return { AND: and };
}

/* -------------------------------------------------------------------------- */
/* Overdue commitments (JSON, paginated)                                       */
/* -------------------------------------------------------------------------- */

export interface OverdueCommitment {
  id: string;
  requisitionNumber: string;
  title: string;
  vendorName: string;
  department: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  purchaseOrderNumber: string | null;
  requester: { id: string; name: string; email: string; department: string };
  orderedAt: string | null;
  /** YYYY-MM-DD. */
  expectedDeliveryDate: string;
  /** Whole days between the expected delivery date and today (always >= 1). */
  daysOverdue: number;
  openLines: number;
  totalAmount: number;
  outstandingValue: number;
}

export interface OverdueCommitmentsPage {
  asOf: string;
  items: OverdueCommitment[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Covers ALL overdue commitments the caller can see, not just this page. */
  summary: CommitmentTotals;
}

export async function listOverdueCommitments(
  user: AuthenticatedUser,
  query: OverdueQuery,
  today: string = todayUtc(),
): Promise<OverdueCommitmentsPage> {
  const where = openCommitmentWhere(user, { overdue: true }, today);

  const [total, rows, summary] = await Promise.all([
    prisma.requisition.count({ where }),
    prisma.requisition.findMany({
      where,
      select: {
        id: true,
        number: true,
        title: true,
        vendorName: true,
        department: true,
        priority: true,
        purchaseOrderNumber: true,
        orderedAt: true,
        expectedDeliveryDate: true,
        totalAmount: true,
        requester: summaryInclude.requester,
        lineItems: { select: { quantity: true, receivedQuantity: true, unitPrice: true, lineTotal: true } },
      },
      // Most overdue first; number breaks ties so pages never overlap.
      orderBy: [{ expectedDeliveryDate: 'asc' }, { number: 'asc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    getCommitmentTotals(user, { overdueBefore: today }),
  ]);

  const todayMs = dateOnly(today).getTime();
  const items = rows.map<OverdueCommitment>((row) => {
    const expected = row.expectedDeliveryDate as Date; // non-null: the WHERE requires `< today`
    const open = row.lineItems.filter(isOpenLine);
    return {
      id: row.id,
      requisitionNumber: formatRequisitionNumber(row.number),
      title: row.title,
      vendorName: row.vendorName,
      department: row.department,
      priority: row.priority,
      purchaseOrderNumber: row.purchaseOrderNumber,
      requester: row.requester,
      orderedAt: row.orderedAt ? row.orderedAt.toISOString() : null,
      expectedDeliveryDate: expected.toISOString().slice(0, 10),
      daysOverdue: Math.round((todayMs - expected.getTime()) / (24 * 60 * 60 * 1000)),
      openLines: open.length,
      totalAmount: moneyToNumber(row.totalAmount),
      outstandingValue: moneyToNumber(sumMoney(open.map(outstandingValueOf))),
    };
  });

  return {
    asOf: today,
    items,
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    summary,
  };
}

/* -------------------------------------------------------------------------- */
/* CSV export of open commitments                                              */
/* -------------------------------------------------------------------------- */

export const OPEN_COMMITMENT_CSV_HEADER = [
  'Requisition Number',
  'Title',
  'Vendor',
  'Department',
  'Requester',
  'Priority',
  'Purchase Order',
  'Ordered At (UTC)',
  'Expected Delivery Date',
  'Overdue',
  'Days Overdue',
  'Line',
  'Item',
  'Unit',
  'Ordered Quantity',
  'Received Quantity',
  'Outstanding Quantity',
  'Unit Price',
  'Outstanding Value',
] as const;

const exportSelect = {
  id: true,
  number: true,
  title: true,
  vendorName: true,
  department: true,
  priority: true,
  purchaseOrderNumber: true,
  orderedAt: true,
  expectedDeliveryDate: true,
  requester: { select: { name: true } },
  lineItems: {
    orderBy: { lineNumber: 'asc' },
    select: {
      lineNumber: true,
      itemName: true,
      unit: true,
      quantity: true,
      receivedQuantity: true,
      unitPrice: true,
      lineTotal: true,
    },
  },
} satisfies Prisma.RequisitionSelect;

type ExportRecord = Prisma.RequisitionGetPayload<{ select: typeof exportSelect }>;

/** One CSV record per OPEN line item (lines that are fully received are not commitments any more). */
export function openCommitmentCsvRows(record: ExportRecord, today: string): string[] {
  const expected = record.expectedDeliveryDate ? record.expectedDeliveryDate.toISOString().slice(0, 10) : '';
  const isOverdue = expected !== '' && expected < today;
  const daysOverdue = isOverdue ? Math.round((dateOnly(today).getTime() - dateOnly(expected).getTime()) / (24 * 60 * 60 * 1000)) : 0;

  return record.lineItems.filter(isOpenLine).map((line) =>
    csvRow([
      formatRequisitionNumber(record.number),
      record.title,
      record.vendorName,
      record.department,
      record.requester.name,
      record.priority,
      record.purchaseOrderNumber,
      record.orderedAt ? record.orderedAt.toISOString() : '',
      expected,
      isOverdue ? 'Yes' : 'No',
      daysOverdue,
      line.lineNumber,
      line.itemName,
      line.unit,
      // Exact decimal strings (never floats): quantities have 3 decimals, money 2.
      line.quantity.toFixed(3),
      line.receivedQuantity.toFixed(3),
      line.quantity.minus(line.receivedQuantity).toFixed(3),
      line.unitPrice.toFixed(2),
      outstandingValueOf(line).toFixed(2),
    ]),
  );
}

async function writeChunk(res: Response, chunk: string): Promise<boolean> {
  if (res.destroyed || res.writableEnded) return false;
  if (!res.write(chunk)) {
    // Respect backpressure so a slow client cannot make the server buffer the whole export.
    await new Promise<void>((resolve) => {
      const done = () => {
        res.off('drain', done);
        res.off('close', done);
        resolve();
      };
      res.once('drain', done);
      res.once('close', done);
    });
  }
  return !res.destroyed;
}

/**
 * Streams the CSV to `res` in keyset-paginated batches (constant memory, no OFFSET scans). Everything that can
 * fail validation or authorisation happens BEFORE the first byte is written, so errors still get a normal JSON
 * error response; only an unexpected database failure mid-stream aborts the connection (the client sees a
 * truncated download, never a half-valid "success").
 */
export async function exportOpenCommitments(
  user: AuthenticatedUser,
  query: ExportOpenCommitmentsQuery,
  res: Response,
  today: string = todayUtc(),
): Promise<{ requisitions: number; rows: number }> {
  const where = openCommitmentWhere(user, query, today);

  const total = await prisma.requisition.count({ where });
  if (total > MAX_EXPORT_REQUISITIONS) {
    throw new AppError(
      413,
      'EXPORT_TOO_LARGE',
      `This export would contain ${total} requisitions (maximum ${MAX_EXPORT_REQUISITIONS}). Narrow it with the overdue, vendor, department or priority filters.`,
    );
  }

  // Fetch the first batch before sending headers so a database error is still a clean JSON 500.
  let batch = await prisma.requisition.findMany({ where, select: exportSelect, orderBy: { number: 'asc' }, take: EXPORT_BATCH_SIZE });

  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="open-commitments-${today}.csv"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  let requisitions = 0;
  let rows = 0;
  try {
    if (!(await writeChunk(res, CSV_BOM + csvRow(OPEN_COMMITMENT_CSV_HEADER)))) return { requisitions, rows };
    while (batch.length > 0) {
      const chunk = batch.flatMap((record) => openCommitmentCsvRows(record, today));
      requisitions += batch.length;
      rows += chunk.length;
      if (chunk.length > 0 && !(await writeChunk(res, chunk.join('')))) return { requisitions, rows };
      if (batch.length < EXPORT_BATCH_SIZE) break;
      const lastNumber = (batch[batch.length - 1] as ExportRecord).number;
      batch = await prisma.requisition.findMany({
        where: { AND: [where, { number: { gt: lastNumber } }] },
        select: exportSelect,
        orderBy: { number: 'asc' },
        take: EXPORT_BATCH_SIZE,
      });
    }
    res.end();
  } catch (error) {
    logger.error({ err: error }, 'Open-commitments CSV export failed mid-stream');
    res.destroy(error instanceof Error ? error : undefined);
  }
  return { requisitions, rows };
}
