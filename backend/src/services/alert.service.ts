import { Prisma } from '../generated/prisma/client';
import type { UserRole } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import type { DismissOverdueAlertInput, ListOverdueAlertsQuery } from '../schemas/alert.schema';
import { currentDateUtc } from '../utils/clock';
import { AppError } from '../utils/errors';
import { moneyToNumber, sumMoney } from '../utils/money';
import { appendAuditEvent } from './audit.service';
import { isOpenLine, outstandingValueOf } from './commitment.service';
import { detailInclude, formatRequisitionNumber, lockAndLoad } from './requisition.service';
import { visibleSql } from './scope';
import type { AuthenticatedUser } from './user.service';

/**
 * Overdue-delivery alerts (Module 6). There is no alerts table: an alert is DERIVED, so it can never be
 * stale. A requisition has an alert when ALL of these hold:
 *   - it is ORDERED and not archived (goods have been ordered and are not yet all received);
 *   - at least one line is still open (received_quantity < quantity);
 *   - its due date is strictly before today (UTC). The due date is the EARLIER of `needed_by` and
 *     `expected_delivery_date` (whichever of the two are set), so a late vendor promise and a missed
 *     business need both raise it. Due today is not overdue; no date at all never alerts.
 * An alert is DISMISSED when an approver dismissed it for the requisition's CURRENT `due_date_revision`.
 * A database trigger moves that revision forward whenever either date changes, so changing a date
 * automatically makes the old dismissal irrelevant: if the new due date later passes, the alert is active again.
 */

/* -------------------------------------------------------------------------- */
/* Shapes                                                                      */
/* -------------------------------------------------------------------------- */

export interface PublicAlertLine {
  lineItemId: string;
  lineNumber: number;
  itemName: string;
  unit: string;
  orderedQuantity: number;
  receivedQuantity: number;
  outstandingQuantity: number;
}

export interface PublicAlertDismissal {
  id: string;
  dismissedBy: { id: string; name: string; role: UserRole };
  dismissedAt: string;
  comment: string | null;
}

export interface PublicOverdueAlert {
  /** The requisition the alert is about (an alert has no id of its own). */
  requisitionId: string;
  requisitionNumber: string;
  title: string;
  vendorName: string;
  department: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  requester: { id: string; name: string; email: string; department: string };
  neededBy: string | null;
  expectedDeliveryDate: string | null;
  /** The earlier of neededBy / expectedDeliveryDate: the date that made this overdue. */
  dueDate: string;
  dueDateSource: 'NEEDED_BY' | 'EXPECTED_DELIVERY_DATE' | 'BOTH';
  daysOverdue: number;
  /** Lines still waiting for goods. */
  openLines: number;
  /** Money value of everything still to be delivered (exact: line total minus received value). */
  outstandingValue: number;
  lines: PublicAlertLine[];
  status: 'ACTIVE' | 'DISMISSED';
  /** Present when status is DISMISSED. */
  dismissal: PublicAlertDismissal | null;
}

export interface OverdueAlertPage {
  items: PublicOverdueAlert[];
  page: number;
  pageSize: number;
  /** Rows matching the requested `status` filter. */
  total: number;
  totalPages: number;
  /** Counts over everything the caller may see, regardless of the status filter. */
  summary: { active: number; dismissed: number };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

/* -------------------------------------------------------------------------- */
/* Pure rules (shared by the list, the dismissal check and the tests)         */
/* -------------------------------------------------------------------------- */

/** Earlier of the two dates, or null when neither is set. Both are YYYY-MM-DD strings. */
export function effectiveDueDate(neededBy: string | null, expected: string | null): string | null {
  if (neededBy && expected) return neededBy < expected ? neededBy : expected;
  return neededBy ?? expected;
}

export function daysBetween(fromIsoDate: string, toIsoDate: string): number {
  return Math.round((Date.parse(`${toIsoDate}T00:00:00.000Z`) - Date.parse(`${fromIsoDate}T00:00:00.000Z`)) / DAY_MS);
}

type DetailRecord = Prisma.RequisitionGetPayload<{ include: typeof detailInclude }>;
type DismissalRecord = Prisma.RequisitionAlertDismissalGetPayload<Record<string, never>>;

/**
 * Is this requisition's alert raised right now? (Dismissal is a separate question.) Mirrors the SQL in
 * `matchingIdsSql`; tests assert both agree.
 */
export function isOverdueAlertRaised(record: Pick<DetailRecord, 'status' | 'archivedAt' | 'neededBy' | 'expectedDeliveryDate' | 'lineItems'>, today: string): boolean {
  if (record.status !== 'ORDERED' || record.archivedAt !== null) return false;
  if (!record.lineItems.some(isOpenLine)) return false;
  const due = effectiveDueDate(iso(record.neededBy), iso(record.expectedDeliveryDate));
  return due !== null && due < today;
}

function toPublicAlert(record: DetailRecord, dismissal: DismissalRecord | undefined, today: string): PublicOverdueAlert {
  const neededBy = iso(record.neededBy);
  const expected = iso(record.expectedDeliveryDate);
  const dueDate = effectiveDueDate(neededBy, expected) as string; // raised alerts always have a due date
  const open = record.lineItems.filter(isOpenLine);
  return {
    requisitionId: record.id,
    requisitionNumber: formatRequisitionNumber(record.number),
    title: record.title,
    vendorName: record.vendorName,
    department: record.department,
    priority: record.priority,
    requester: record.requester,
    neededBy,
    expectedDeliveryDate: expected,
    dueDate,
    dueDateSource: neededBy === expected ? 'BOTH' : neededBy === dueDate ? 'NEEDED_BY' : 'EXPECTED_DELIVERY_DATE',
    daysOverdue: daysBetween(dueDate, today),
    openLines: open.length,
    outstandingValue: moneyToNumber(sumMoney(open.map(outstandingValueOf))),
    lines: open.map((line) => ({
      lineItemId: line.id,
      lineNumber: line.lineNumber,
      itemName: line.itemName,
      unit: line.unit,
      orderedQuantity: moneyToNumber(line.quantity),
      receivedQuantity: moneyToNumber(line.receivedQuantity),
      outstandingQuantity: moneyToNumber(line.quantity.minus(line.receivedQuantity)),
    })),
    status: dismissal ? 'DISMISSED' : 'ACTIVE',
    dismissal: dismissal
      ? {
          id: dismissal.id,
          dismissedBy: { id: dismissal.dismissedById, name: dismissal.dismisserName, role: dismissal.dismisserRole },
          dismissedAt: dismissal.createdAt.toISOString(),
          comment: dismissal.comment,
        }
      : null,
  };
}

/* -------------------------------------------------------------------------- */
/* List                                                                        */
/* -------------------------------------------------------------------------- */

/**
 * The SQL twin of `isOverdueAlertRaised` plus the dismissal join. Table aliases: r = requisitions,
 * d = the dismissal for the CURRENT due-date revision (NULL when not dismissed). `LEAST` ignores NULLs, so it is
 * "the earlier of the dates that are set" and NULL only when neither is.
 */
function matchingFromSql(user: AuthenticatedUser, today: string): Prisma.Sql {
  return Prisma.sql`
    FROM "requisitions" r
    LEFT JOIN "requisition_alert_dismissals" d
      ON d."requisition_id" = r."id" AND d."due_date_revision" = r."due_date_revision"
    WHERE ${visibleSql(user)}
      AND r."status" = 'ORDERED'
      AND r."archived_at" IS NULL
      AND LEAST(r."needed_by", r."expected_delivery_date") < ${today}::date
      AND EXISTS (SELECT 1 FROM "requisition_line_items" li
                  WHERE li."requisition_id" = r."id" AND li."received_quantity" < li."quantity")`;
}

/**
 * Alerts the caller may see, most overdue first. Visibility is the usual rule (requesters: their own;
 * approvers: everyone's non-drafts). Reads one consistent snapshot.
 */
export async function listOverdueAlerts(
  user: AuthenticatedUser,
  query: ListOverdueAlertsQuery,
  today: string = currentDateUtc(),
): Promise<OverdueAlertPage> {
  const from = matchingFromSql(user, today);
  const statusFilter =
    query.status === 'active' ? Prisma.sql`AND d."id" IS NULL` : query.status === 'dismissed' ? Prisma.sql`AND d."id" IS NOT NULL` : Prisma.empty;

  return prisma.$transaction(
    async (tx) => {
      const [counts] = await tx.$queryRaw<Array<{ active: number; dismissed: number }>>(Prisma.sql`
        SELECT COUNT(*) FILTER (WHERE d."id" IS NULL)::int AS active,
               COUNT(*) FILTER (WHERE d."id" IS NOT NULL)::int AS dismissed
        ${from}`);
      const active = counts?.active ?? 0;
      const dismissed = counts?.dismissed ?? 0;
      const total = query.status === 'active' ? active : query.status === 'dismissed' ? dismissed : active + dismissed;

      const rows = await tx.$queryRaw<Array<{ id: string; dismissal_id: string | null }>>(Prisma.sql`
        SELECT r."id", d."id" AS dismissal_id
        ${from} ${statusFilter}
        ORDER BY LEAST(r."needed_by", r."expected_delivery_date") ASC, r."number" ASC
        LIMIT ${query.pageSize} OFFSET ${(query.page - 1) * query.pageSize}`);

      const records = await tx.requisition.findMany({ where: { id: { in: rows.map((row) => row.id) } }, include: detailInclude });
      const byId = new Map(records.map((record) => [record.id, record]));
      const dismissals = await tx.requisitionAlertDismissal.findMany({
        where: { id: { in: rows.flatMap((row) => (row.dismissal_id ? [row.dismissal_id] : [])) } },
      });
      const dismissalById = new Map(dismissals.map((dismissal) => [dismissal.id, dismissal]));

      const items = rows.flatMap((row) => {
        const record = byId.get(row.id);
        return record ? [toPublicAlert(record, row.dismissal_id ? dismissalById.get(row.dismissal_id) : undefined, today)] : [];
      });
      return { items, page: query.page, pageSize: query.pageSize, total, totalPages: Math.max(1, Math.ceil(total / query.pageSize)), summary: { active, dismissed } };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}

/* -------------------------------------------------------------------------- */
/* Dismiss                                                                     */
/* -------------------------------------------------------------------------- */

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * An approver acknowledges an overdue alert. In ONE transaction holding the requisition's row lock:
 *   visibility (404) -> approver role (403) -> not your own requisition (403) -> alert currently raised (409)
 *   -> not already dismissed for the current due-date revision (409) -> dismissal row + audit event.
 * The unique (requisition, revision) index is the backstop: two simultaneous dismissals can never both succeed.
 * Dismissal is shared: it hides the alert for everybody until a delivery date changes.
 */
export async function dismissOverdueAlert(
  user: AuthenticatedUser,
  id: string,
  input: DismissOverdueAlertInput,
  today: string = currentDateUtc(),
): Promise<PublicOverdueAlert> {
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await lockAndLoad(tx, id, user);

      // The route already requires the APPROVER role; the service re-checks so it is safe to call from anywhere.
      if (user.role !== 'APPROVER') {
        throw AppError.forbidden('FORBIDDEN', 'This action requires the APPROVER role.');
      }
      if (current.requesterId === user.id) {
        throw AppError.forbidden('SELF_DISMISSAL_FORBIDDEN', 'You cannot dismiss an alert on your own requisition.');
      }
      if (!isOverdueAlertRaised(current, today)) {
        throw AppError.conflict('ALERT_NOT_ACTIVE', 'This requisition has no overdue delivery alert right now.');
      }
      const existing = await tx.requisitionAlertDismissal.findUnique({
        where: { requisitionId_dueDateRevision: { requisitionId: id, dueDateRevision: current.dueDateRevision } },
        select: { id: true },
      });
      if (existing) {
        throw AppError.conflict('ALERT_ALREADY_DISMISSED', 'This alert has already been dismissed.');
      }

      const now = new Date();
      const dueDate = effectiveDueDate(iso(current.neededBy), iso(current.expectedDeliveryDate)) as string;
      const dismissal = await tx.requisitionAlertDismissal.create({
        data: {
          requisitionId: id,
          dueDateRevision: current.dueDateRevision,
          dueDate: new Date(`${dueDate}T00:00:00.000Z`),
          dismissedById: user.id,
          dismisserName: user.name,
          dismisserRole: user.role,
          comment: input.comment,
          createdAt: now,
        },
      });
      await appendAuditEvent(tx, user, {
        requisitionId: id,
        eventType: 'ALERT_DISMISSED',
        previousStatus: 'ORDERED',
        newStatus: 'ORDERED',
        comment: input.comment,
        details: { alert: 'OVERDUE_DELIVERY', dueDate, dueDateRevision: current.dueDateRevision, dismissalId: dismissal.id },
        createdAt: now,
      });
      return toPublicAlert(current, dismissal, today);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw AppError.conflict('ALERT_ALREADY_DISMISSED', 'This alert has already been dismissed.');
    }
    throw error;
  }
}
