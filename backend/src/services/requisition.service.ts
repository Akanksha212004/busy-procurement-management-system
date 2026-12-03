import { Prisma } from '../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/errors';
import { computeLineTotal, exceedsMaxMoney, moneyToNumber, sumMoney } from '../utils/money';
import { appendAuditEvent } from './audit.service';
import type {
  CreateRequisitionInput,
  LineItemInput,
  ListRequisitionsQuery,
  UpdateRequisitionInput,
} from '../schemas/requisition.schema';
import type { AuthenticatedUser } from './user.service';

/* -------------------------------------------------------------------------- */
/* Shapes                                                                      */
/* -------------------------------------------------------------------------- */

const requesterSelect = { id: true, name: true, email: true, department: true } satisfies Prisma.UserSelect;

export const summaryInclude = {
  requester: { select: requesterSelect },
  assignedApprover: { select: requesterSelect },
  decidedBy: { select: requesterSelect },
  orderedBy: { select: requesterSelect },
  _count: { select: { lineItems: true } },
} satisfies Prisma.RequisitionInclude;

export const detailInclude = {
  ...summaryInclude,
  lineItems: { orderBy: { lineNumber: 'asc' } },
} satisfies Prisma.RequisitionInclude;

type SummaryRecord = Prisma.RequisitionGetPayload<{ include: typeof summaryInclude }>;
type DetailRecord = Prisma.RequisitionGetPayload<{ include: typeof detailInclude }>;
type LineItemRecord = DetailRecord['lineItems'][number];

export interface PublicLineItem {
  id: string;
  lineNumber: number;
  /** Product / item name. */
  itemName: string;
  /** Optional extra detail; empty string when not provided. */
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  /** quantity x unitPrice, rounded half-up to 2 decimals, computed by the server. */
  lineTotal: number;
  /** Running total received so far (Module 4). 0 until the requisition is ORDERED and goods arrive. */
  receivedQuantity: number;
  /** quantity - receivedQuantity, computed exactly on the server (Module 4). */
  outstandingQuantity: number;
}

export interface PublicRequisition {
  id: string;
  /** Sequential number as shown to users, e.g. "REQ-000042". */
  requisitionNumber: string;
  title: string;
  description: string;
  department: string;
  /** Supplier name; empty string when not provided. */
  vendorName: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'ORDERED' | 'RECEIVED';
  /** YYYY-MM-DD or null. */
  neededBy: string | null;
  /** Server-computed exact sum of the line totals (JSON number, same convention as approvalLimit). */
  totalAmount: number;
  lineItemCount: number;
  requester: { id: string; name: string; email: string; department: string };
  /** Approver responsible for the decision; null until one is assigned (Module 3). */
  assignedApprover: { id: string; name: string; email: string; department: string } | null;
  assignedAt: string | null;
  /** Set once the requisition is APPROVED / REJECTED (Module 3). */
  decidedAt: string | null;
  decidedBy: { id: string; name: string; email: string; department: string } | null;
  /** Approval comment (may be null) or the rejection reason. Null while DRAFT / SUBMITTED. */
  decisionComment: string | null;
  /** Order details (Module 4); all null until the requisition is ORDERED. */
  orderedAt: string | null;
  orderedBy: { id: string; name: string; email: string; department: string } | null;
  purchaseOrderNumber: string | null;
  /** YYYY-MM-DD or null. */
  expectedDeliveryDate: string | null;
  orderNotes: string | null;
  /** When the last outstanding quantity arrived; set only once the requisition is RECEIVED. */
  receivedAt: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Present on detail / create / update / state-change responses, omitted from list rows. */
  lineItems?: PublicLineItem[];
}

export interface RequisitionPage {
  items: PublicRequisition[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function formatRequisitionNumber(n: number): string {
  return `REQ-${String(n).padStart(6, '0')}`;
}

function toPublicLineItem(item: LineItemRecord): PublicLineItem {
  return {
    id: item.id,
    lineNumber: item.lineNumber,
    itemName: item.itemName,
    description: item.description,
    quantity: moneyToNumber(item.quantity),
    unit: item.unit,
    unitPrice: moneyToNumber(item.unitPrice),
    lineTotal: moneyToNumber(item.lineTotal),
    receivedQuantity: moneyToNumber(item.receivedQuantity),
    outstandingQuantity: moneyToNumber(item.quantity.minus(item.receivedQuantity)),
  };
}

export function toPublicRequisition(record: SummaryRecord | DetailRecord): PublicRequisition {
  const lineItems = 'lineItems' in record ? record.lineItems.map(toPublicLineItem) : undefined;
  return {
    id: record.id,
    requisitionNumber: formatRequisitionNumber(record.number),
    title: record.title,
    description: record.description,
    department: record.department,
    vendorName: record.vendorName,
    priority: record.priority,
    status: record.status,
    neededBy: record.neededBy ? record.neededBy.toISOString().slice(0, 10) : null,
    totalAmount: moneyToNumber(record.totalAmount),
    lineItemCount: record._count.lineItems,
    requester: record.requester,
    assignedApprover: record.assignedApprover,
    assignedAt: record.assignedAt ? record.assignedAt.toISOString() : null,
    decidedAt: record.decidedAt ? record.decidedAt.toISOString() : null,
    decidedBy: record.decidedBy,
    decisionComment: record.decisionComment,
    orderedAt: record.orderedAt ? record.orderedAt.toISOString() : null,
    orderedBy: record.orderedBy,
    purchaseOrderNumber: record.purchaseOrderNumber,
    expectedDeliveryDate: record.expectedDeliveryDate ? record.expectedDeliveryDate.toISOString().slice(0, 10) : null,
    orderNotes: record.orderNotes,
    receivedAt: record.receivedAt ? record.receivedAt.toISOString() : null,
    isArchived: record.archivedAt !== null,
    archivedAt: record.archivedAt ? record.archivedAt.toISOString() : null,
    submittedAt: record.submittedAt ? record.submittedAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    ...(lineItems ? { lineItems } : {}),
  };
}

/* -------------------------------------------------------------------------- */
/* Authorization & state helpers                                               */
/* -------------------------------------------------------------------------- */

/**
 * Read visibility. A user always sees their own requisitions. An APPROVER additionally sees
 * other people's SUBMITTED requisitions (never their drafts). Anything else does not exist
 * as far as the caller can tell (404, not 403), so ids cannot be probed.
 */
export function visibleTo(user: AuthenticatedUser): Prisma.RequisitionWhereInput {
  if (user.role === 'APPROVER') {
    return { OR: [{ requesterId: user.id }, { status: { not: 'DRAFT' } }] };
  }
  return { requesterId: user.id };
}

function canView(user: AuthenticatedUser, record: { requesterId: string; status: string }): boolean {
  return record.requesterId === user.id || (user.role === 'APPROVER' && record.status !== 'DRAFT');
}

const notFound = () => AppError.notFound('REQUISITION_NOT_FOUND', 'Requisition was not found.');

function assertOwner(user: AuthenticatedUser, record: { requesterId: string }): void {
  if (record.requesterId !== user.id) {
    throw AppError.forbidden('NOT_REQUISITION_OWNER', 'Only the requester who created this requisition can do that.');
  }
}

/** Today's calendar date (UTC) as YYYY-MM-DD. ISO dates compare correctly as strings. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function assertNeededByNotPast(neededBy: string): void {
  if (neededBy < todayUtc()) {
    throw AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', {
      neededBy: ['Needed-by date cannot be in the past.'],
    });
  }
}

export function dateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/**
 * Loads a requisition under a row lock (`SELECT ... FOR UPDATE`) so concurrent edit / submit /
 * archive requests on the same requisition are serialised and always re-check the CURRENT state.
 */
export async function lockAndLoad(tx: Prisma.TransactionClient, id: string, user: AuthenticatedUser): Promise<DetailRecord> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT "id" FROM "requisitions" WHERE "id" = ${id}::uuid FOR UPDATE`,
  );
  if (locked.length === 0) throw notFound();
  const record = await tx.requisition.findUnique({ where: { id }, include: detailInclude });
  if (!record || !canView(user, record)) throw notFound();
  return record;
}

function assertEditableDraft(record: { status: string; archivedAt: Date | null }, verb: 'edit' | 'submit'): void {
  if (record.archivedAt !== null) {
    throw AppError.conflict('REQUISITION_ARCHIVED', `This requisition is archived. Restore it before you ${verb} it.`);
  }
  if (record.status !== 'DRAFT') {
    throw AppError.conflict(
      'REQUISITION_NOT_DRAFT',
      verb === 'edit' ? 'Only draft requisitions can be edited.' : 'Only draft requisitions can be submitted.',
    );
  }
}

/* -------------------------------------------------------------------------- */
/* Line items & totals (all arithmetic is exact Decimal, done here — never by the client) */
/* -------------------------------------------------------------------------- */

interface BuiltLine {
  id: string | undefined;
  lineNumber: number;
  itemName: string;
  description: string;
  quantity: Prisma.Decimal;
  unit: string;
  unitPrice: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

function buildLines(items: LineItemInput[]): { lines: BuiltLine[]; total: Prisma.Decimal } {
  const problems: Record<string, string[]> = {};
  const lines = items.map<BuiltLine>((item, index) => {
    const lineTotal = computeLineTotal(item.quantity, item.unitPrice);
    if (exceedsMaxMoney(lineTotal)) {
      problems[`lineItems.${index}.unitPrice`] = ['Line total is too large (maximum 999,999,999,999.99).'];
    }
    return {
      id: item.id,
      lineNumber: index + 1,
      itemName: item.itemName,
      description: item.description,
      quantity: new Prisma.Decimal(item.quantity),
      unit: item.unit,
      unitPrice: new Prisma.Decimal(item.unitPrice),
      lineTotal,
    };
  });
  const total = sumMoney(lines.map((line) => line.lineTotal));
  if (Object.keys(problems).length === 0 && exceedsMaxMoney(total)) {
    problems['lineItems'] = ['Requisition total is too large (maximum 999,999,999,999.99).'];
  }
  if (Object.keys(problems).length > 0) {
    throw AppError.badRequest('AMOUNT_TOO_LARGE', 'Amounts exceed the supported maximum.', problems);
  }
  return { lines, total };
}

function lineCreateData(requisitionId: string, line: BuiltLine): Prisma.RequisitionLineItemCreateManyInput {
  return {
    ...(line.id ? { id: line.id } : {}),
    requisitionId,
    lineNumber: line.lineNumber,
    itemName: line.itemName,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    lineTotal: line.lineTotal,
  };
}

/* -------------------------------------------------------------------------- */
/* Operations                                                                  */
/* -------------------------------------------------------------------------- */

export async function createRequisition(user: AuthenticatedUser, input: CreateRequisitionInput): Promise<PublicRequisition> {
  if (input.neededBy) assertNeededByNotPast(input.neededBy);
  if (input.lineItems.some((item) => item.id !== undefined)) {
    throw AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', {
      lineItems: ['Line item ids are assigned by the server; do not send them when creating.'],
    });
  }
  const { lines, total } = buildLines(input.lineItems);

  // The requisition and its CREATED audit event are one atomic unit.
  const created = await prisma.$transaction(async (tx) => {
    const record = await tx.requisition.create({
      data: {
        title: input.title,
        description: input.description,
        department: input.department ?? user.department,
        vendorName: input.vendorName,
        priority: input.priority,
        neededBy: input.neededBy ? dateOnly(input.neededBy) : null,
        totalAmount: total,
        requesterId: user.id, // always the caller, never from the request body
        lineItems: {
          create: lines.map((line) => ({
            lineNumber: line.lineNumber,
            itemName: line.itemName,
            description: line.description,
            quantity: line.quantity,
            unit: line.unit,
            unitPrice: line.unitPrice,
            lineTotal: line.lineTotal,
          })),
        },
      },
      include: detailInclude,
    });
    await appendAuditEvent(tx, user, {
      requisitionId: record.id,
      eventType: 'CREATED',
      previousStatus: 'DRAFT',
      newStatus: 'DRAFT',
      details: { title: record.title, totalAmount: moneyToNumber(record.totalAmount), lineItemCount: lines.length },
      createdAt: record.createdAt,
    });
    return record;
  });
  return toPublicRequisition(created);
}

/**
 * Escapes the LIKE wildcards (`%`, `_`) and the escape character itself. Prisma's `contains` and its
 * case-insensitive `equals` compile to LIKE / ILIKE WITHOUT escaping, so without this a search for "%" matches
 * every row and "I_" matches "IT". Postgres' default LIKE escape character is the backslash.
 */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

/** Sort columns that may be NULL: nulls always go last so "no date" rows never lead the first page. */
const NULLABLE_SORT_FIELDS = new Set(['submittedAt', 'expectedDeliveryDate']);

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Builds the WHERE clause for the list endpoint. Visibility (`visibleTo`) is ALWAYS the first condition, so no
 * combination of filters can widen what the caller may see (e.g. `requesterId` of someone else, or `status=DRAFT`
 * as an approver, simply matches nothing).
 */
export function buildListWhere(user: AuthenticatedUser, query: ListRequisitionsQuery, today: string = todayUtc()): Prisma.RequisitionWhereInput {
  const and: Prisma.RequisitionWhereInput[] = [visibleTo(user)];
  if (query.archived === 'active') and.push({ archivedAt: null });
  if (query.archived === 'archived') and.push({ archivedAt: { not: null } });
  if (query.status) and.push({ status: query.status });
  if (query.mine) and.push({ requesterId: user.id });
  if (query.assignedToMe) and.push({ assignedApproverId: user.id });
  if (query.priority) and.push({ priority: query.priority });
  if (query.department) and.push({ department: { equals: escapeLike(query.department), mode: 'insensitive' } });
  if (query.vendor) and.push({ vendorName: { contains: escapeLike(query.vendor), mode: 'insensitive' } });
  if (query.requesterId) and.push({ requesterId: query.requesterId });

  // Inclusive ranges: `createdTo` covers the whole day, hence "< start of the next day".
  if (query.createdFrom || query.createdTo) {
    and.push({
      createdAt: {
        ...(query.createdFrom ? { gte: dateOnly(query.createdFrom) } : {}),
        ...(query.createdTo ? { lt: new Date(dateOnly(query.createdTo).getTime() + ONE_DAY_MS) } : {}),
      },
    });
  }
  if (query.neededFrom || query.neededTo) {
    and.push({
      neededBy: {
        ...(query.neededFrom ? { gte: dateOnly(query.neededFrom) } : {}),
        ...(query.neededTo ? { lte: dateOnly(query.neededTo) } : {}),
      },
    });
  }
  if (query.minAmount !== undefined || query.maxAmount !== undefined) {
    and.push({
      totalAmount: {
        ...(query.minAmount !== undefined ? { gte: new Prisma.Decimal(query.minAmount) } : {}),
        ...(query.maxAmount !== undefined ? { lte: new Prisma.Decimal(query.maxAmount) } : {}),
      },
    });
  }
  if (query.overdue) {
    and.push({ status: 'ORDERED', expectedDeliveryDate: { lt: dateOnly(today) } });
  }
  if (query.q) {
    const numberMatch = /^(?:req-?)?0*(\d{1,9})$/i.exec(query.q);
    const text = escapeLike(query.q);
    and.push({
      OR: [
        { title: { contains: text, mode: 'insensitive' } },
        { vendorName: { contains: text, mode: 'insensitive' } },
        { description: { contains: text, mode: 'insensitive' } },
        { purchaseOrderNumber: { contains: text, mode: 'insensitive' } },
        { lineItems: { some: { itemName: { contains: text, mode: 'insensitive' } } } },
        ...(numberMatch?.[1] ? [{ number: Number(numberMatch[1]) }] : []),
      ],
    });
  }
  return { AND: and };
}

export function buildListOrderBy(query: ListRequisitionsQuery): Prisma.RequisitionOrderByWithRelationInput[] {
  const sortField = query.sortBy === 'requisitionNumber' ? 'number' : query.sortBy;
  const primary: Prisma.RequisitionOrderByWithRelationInput = NULLABLE_SORT_FIELDS.has(sortField)
    ? { [sortField]: { sort: query.sortOrder, nulls: 'last' } }
    : { [sortField]: query.sortOrder };
  // `id` as a tiebreaker keeps pagination stable when the sort column has duplicates.
  return [primary, { id: 'asc' }];
}

export async function listRequisitions(user: AuthenticatedUser, query: ListRequisitionsQuery): Promise<RequisitionPage> {
  const where = buildListWhere(user, query);

  const [total, rows] = await prisma.$transaction([
    prisma.requisition.count({ where }),
    prisma.requisition.findMany({
      where,
      include: summaryInclude,
      orderBy: buildListOrderBy(query),
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toPublicRequisition),
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getRequisition(user: AuthenticatedUser, id: string): Promise<PublicRequisition> {
  const record = await prisma.requisition.findFirst({
    where: { AND: [{ id }, visibleTo(user)] },
    include: detailInclude,
  });
  if (!record) throw notFound();
  return toPublicRequisition(record);
}

/**
 * What a draft edit actually changes, as `{ field: { from, to } }` (only fields whose value differs).
 * Line items are summarised (count + exact total) rather than dumped, because the edit replaces them wholesale.
 */
function describeDraftChanges(
  current: DetailRecord,
  input: UpdateRequisitionInput,
  built: { lines: BuiltLine[]; total: Prisma.Decimal } | undefined,
): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const scalar = (field: 'title' | 'description' | 'department' | 'vendorName' | 'priority') => {
    const next = input[field];
    if (next !== undefined && next !== current[field]) changes[field] = { from: current[field], to: next };
  };
  scalar('title');
  scalar('description');
  scalar('department');
  scalar('vendorName');
  scalar('priority');
  if (input.neededBy !== undefined) {
    const stored = current.neededBy ? current.neededBy.toISOString().slice(0, 10) : null;
    if ((input.neededBy ?? null) !== stored) changes['neededBy'] = { from: stored, to: input.neededBy ?? null };
  }
  if (built) {
    const same =
      built.lines.length === current.lineItems.length &&
      built.lines.every((line, index) => {
        const old = current.lineItems[index];
        return (
          old !== undefined &&
          old.itemName === line.itemName &&
          old.description === line.description &&
          old.unit === line.unit &&
          old.quantity.equals(line.quantity) &&
          old.unitPrice.equals(line.unitPrice)
        );
      });
    if (!same) {
      changes['lineItems'] = {
        from: { count: current.lineItems.length, totalAmount: moneyToNumber(current.totalAmount) },
        to: { count: built.lines.length, totalAmount: moneyToNumber(built.total) },
      };
    }
  }
  return changes;
}

export async function updateDraft(user: AuthenticatedUser, id: string, input: UpdateRequisitionInput): Promise<PublicRequisition> {
  // Compute totals before taking the lock so the lock is held as briefly as possible.
  const built = input.lineItems ? buildLines(input.lineItems) : undefined;

  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);
    assertOwner(user, current);
    assertEditableDraft(current, 'edit');

    if (built) {
      const owned = new Set(current.lineItems.map((line) => line.id));
      const foreign = built.lines.filter((line) => line.id !== undefined && !owned.has(line.id));
      if (foreign.length > 0) {
        throw AppError.badRequest('VALIDATION_ERROR', 'Request validation failed.', {
          lineItems: ['One or more line item ids do not belong to this requisition.'],
        });
      }
    }

    // A past date is only rejected when the caller actually changes the date, so re-saving an
    // older draft with its unchanged date still works (submit re-checks it).
    if (input.neededBy) {
      const stored = current.neededBy ? current.neededBy.toISOString().slice(0, 10) : null;
      if (input.neededBy !== stored) assertNeededByNotPast(input.neededBy);
    }

    const changes = describeDraftChanges(current, input, built);

    if (built) {
      await tx.requisitionLineItem.deleteMany({ where: { requisitionId: id } });
      if (built.lines.length > 0) {
        await tx.requisitionLineItem.createMany({ data: built.lines.map((line) => lineCreateData(id, line)) });
      }
    }

    await tx.requisition.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.department !== undefined ? { department: input.department } : {}),
        ...(input.vendorName !== undefined ? { vendorName: input.vendorName } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.neededBy !== undefined ? { neededBy: input.neededBy ? dateOnly(input.neededBy) : null } : {}),
        ...(built ? { totalAmount: built.total } : {}),
      },
    });

    // One EDITED event per save that actually changed something (a no-op save is not history).
    if (Object.keys(changes).length > 0) {
      await appendAuditEvent(tx, user, {
        requisitionId: id,
        eventType: 'EDITED',
        previousStatus: 'DRAFT',
        newStatus: 'DRAFT',
        details: { changedFields: Object.keys(changes), changes: changes as Prisma.InputJsonObject },
        createdAt: new Date(),
      });
    }

    const saved = await tx.requisition.findUniqueOrThrow({ where: { id }, include: detailInclude });
    return toPublicRequisition(saved);
  });
}

export async function submitRequisition(user: AuthenticatedUser, id: string): Promise<PublicRequisition> {
  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);
    assertOwner(user, current);
    assertEditableDraft(current, 'submit');

    // Recompute from the stored lines rather than trusting the stored total.
    const total = sumMoney(current.lineItems.map((line) => line.lineTotal));

    const problems: Record<string, string[]> = {};
    if (current.lineItems.length === 0) {
      problems['lineItems'] = ['Add at least one line item before submitting.'];
    } else if (total.lessThanOrEqualTo(0)) {
      problems['totalAmount'] = ['The requisition total must be greater than zero.'];
    }
    if (current.neededBy && current.neededBy.toISOString().slice(0, 10) < todayUtc()) {
      problems['neededBy'] = ['Needed-by date is in the past. Update it before submitting.'];
    }
    if (Object.keys(problems).length > 0) {
      throw AppError.badRequest('REQUISITION_NOT_SUBMITTABLE', 'This requisition cannot be submitted yet.', problems);
    }

    const now = new Date();
    const submitted = await tx.requisition.update({
      where: { id },
      data: { status: 'SUBMITTED', submittedAt: now, totalAmount: total },
      include: detailInclude,
    });
    await appendAuditEvent(tx, user, {
      requisitionId: id,
      eventType: 'SUBMITTED',
      previousStatus: 'DRAFT',
      newStatus: 'SUBMITTED',
      details: { totalAmount: moneyToNumber(total), lineItemCount: current.lineItems.length },
      createdAt: now,
    });
    return toPublicRequisition(submitted);
  });
}

export async function archiveRequisition(user: AuthenticatedUser, id: string): Promise<PublicRequisition> {
  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);
    assertOwner(user, current);
    if (current.status !== 'DRAFT') {
      throw AppError.conflict('REQUISITION_NOT_DRAFT', 'Only draft requisitions can be archived.');
    }
    if (current.archivedAt !== null) {
      throw AppError.conflict('REQUISITION_ALREADY_ARCHIVED', 'This requisition is already archived.');
    }
    const archived = await tx.requisition.update({
      where: { id },
      data: { archivedAt: new Date() },
      include: detailInclude,
    });
    return toPublicRequisition(archived);
  });
}

export async function restoreRequisition(user: AuthenticatedUser, id: string): Promise<PublicRequisition> {
  return prisma.$transaction(async (tx) => {
    const current = await lockAndLoad(tx, id, user);
    assertOwner(user, current);
    if (current.archivedAt === null) {
      throw AppError.conflict('REQUISITION_NOT_ARCHIVED', 'This requisition is not archived.');
    }
    const restored = await tx.requisition.update({
      where: { id },
      data: { archivedAt: null },
      include: detailInclude,
    });
    return toPublicRequisition(restored);
  });
}
