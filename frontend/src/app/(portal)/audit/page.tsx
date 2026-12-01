'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { auditService, getErrorMessage } from '@/src/services/api';
import type {
  AuditActionType,
  AuditEntityType,
  AuditEvent,
  AuditFilterParams,
  AuditListResponse,
} from '@/src/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  Modal,
  RoleBadge,
  useToast,
} from '@/src/components/ui';
import { formatDateTime } from '@/src/lib/dates';
import { formatInteger } from '@/src/lib/format';
import { triggerFileDownload } from '@/src/lib/csv';

const PAGE_SIZE = 15;

const ACTION_LABELS: Record<AuditActionType, string> = {
  REQUISITION_CREATED: 'Requisition Created',
  REQUISITION_UPDATED: 'Requisition Updated',
  REQUISITION_SUBMITTED: 'Requisition Submitted',
  REQUISITION_APPROVED: 'Requisition Approved',
  REQUISITION_REJECTED: 'Requisition Rejected',
  CHANGES_REQUESTED: 'Changes Requested',
  REQUISITION_CANCELLED: 'Requisition Cancelled',
  BULK_APPROVED: 'Bulk Approved',
  RECEIPT_RECORDED: 'Partial Receipt Recorded',
  RECEIVING_COMPLETED: 'Receiving Completed',
  ALERT_ACKNOWLEDGED: 'Alert Acknowledged',
  POLICY_UPDATED: 'Policy Updated',
  USER_LOGIN: 'User Sign-In',
  PROFILE_UPDATED: 'Profile Updated',
};

const ENTITY_LABELS: Record<AuditEntityType, string> = {
  REQUISITION: 'Requisition',
  PURCHASE_ORDER: 'Purchase Order',
  ALERT: 'Alert',
  POLICY: 'Approval Policy',
  USER: 'User Account',
};

export default function AuditHistoryPage() {
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<AuditActionType | 'ALL'>(
    'ALL'
  );
  const [entityFilter, setEntityFilter] = useState<AuditEntityType | 'ALL'>(
    'ALL'
  );
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AuditListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const queryParams = useMemo<AuditFilterParams>(
    () => ({
      search: debouncedSearch || undefined,
      action: actionFilter,
      entityType: entityFilter,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      page,
      pageSize: PAGE_SIZE,
    }),
    [debouncedSearch, actionFilter, entityFilter, dateFrom, dateTo, page]
  );

  const loadAuditLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await auditService.list(queryParams);
      setData(res.data);
    } catch (err) {
      setData(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = await auditService.exportCsv(queryParams);
      triggerFileDownload(
        blob,
        `audit-history-${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast({ message: 'Audit history CSV exported.', tone: 'success' });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const getEntityHref = (ev: AuditEvent): string | null => {
    if (ev.entityType === 'REQUISITION') {
      return `/requisitions/${encodeURIComponent(ev.entityId)}`;
    }
    if (ev.entityType === 'PURCHASE_ORDER') {
      return `/receiving?po=${encodeURIComponent(ev.entityId)}`;
    }
    if (ev.entityType === 'ALERT') {
      return '/alerts';
    }
    return null;
  };

  const summary = data?.summary;
  const items = data?.items ?? [];
  const totalPages = Math.max(1, data?.totalPages ?? 1);

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-lg w-fit">
            Compliance &amp; Traceability
          </span>
          <h1 className="text-headline-lg text-on-surface">Audit History</h1>
        </div>
        <div className="flex items-center gap-space-sm">
          <Button
            variant="surface"
            icon="download"
            disabled={exporting}
            onClick={() => void handleExportCsv()}
          >
            {exporting ? 'Exporting...' : 'Export Audit CSV'}
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      {loading && !data ? (
        <LoadingKpiGridSkeleton count={4} />
      ) : summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
          <KpiCard
            variant="compact"
            label="Total Audit Events"
            value={formatInteger(summary.totalEvents)}
            subtext="Immutable ledger records"
            icon="history"
            iconTone="primary"
          />
          <KpiCard
            variant="compact"
            label="Approvals Logged"
            value={formatInteger(summary.approvalsCount)}
            subtext="Single & bulk decisions"
            icon="verified"
            iconTone="secondary"
          />
          <KpiCard
            variant="compact"
            label="Rejections Logged"
            value={formatInteger(summary.rejectionsCount)}
            subtext="With mandatory reason"
            icon="cancel"
            iconTone="error"
          />
          <KpiCard
            variant="compact"
            label="Receiving Events"
            value={formatInteger(summary.receivingEventsCount)}
            subtext="Partial & full receipts"
            icon="inventory_2"
            iconTone="tertiary"
          />
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-wrap items-center gap-space-sm">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Icon
            name="search"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, reference ID, or summary..."
            aria-label="Search audit logs"
            className="w-full h-[38px] pl-10 pr-3 rounded-xl bg-surface-container-low text-on-surface text-body-sm placeholder:text-on-surface-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20"
          />
        </div>

        <div className="relative">
          <select
            aria-label="Filter by audit action"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value as AuditActionType | 'ALL');
              setPage(1);
            }}
            className="h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none"
          >
            <option value="ALL">Action: All</option>
            {(Object.keys(ACTION_LABELS) as AuditActionType[]).map((act) => (
              <option key={act} value={act}>
                {ACTION_LABELS[act]}
              </option>
            ))}
          </select>
          <Icon
            name="expand_more"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
          />
        </div>

        <div className="relative">
          <select
            aria-label="Filter by entity type"
            value={entityFilter}
            onChange={(e) => {
              setEntityFilter(e.target.value as AuditEntityType | 'ALL');
              setPage(1);
            }}
            className="h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none"
          >
            <option value="ALL">Entity: All</option>
            {(Object.keys(ENTITY_LABELS) as AuditEntityType[]).map((ent) => (
              <option key={ent} value={ent}>
                {ENTITY_LABELS[ent]}
              </option>
            ))}
          </select>
          <Icon
            name="expand_more"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
          />
        </div>

        <div className="flex items-center gap-space-xs">
          <input
            type="date"
            aria-label="Audit start date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="h-[38px] px-2.5 rounded-xl bg-surface-container-low text-on-surface text-label-md focus:outline-none"
          />
          <span className="text-on-surface-variant text-label-sm">to</span>
          <input
            type="date"
            aria-label="Audit end date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="h-[38px] px-2.5 rounded-xl bg-surface-container-low text-on-surface text-label-md focus:outline-none"
          />
        </div>
      </div>

      {/* Audit Table */}
      {loading ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={8} />
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Audit History"
          message={error}
          endpoint="GET /audit-logs"
          onRetry={() => void loadAuditLogs()}
        />
      ) : items.length === 0 ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="history"
            title="No audit events found"
            description="System activity logs matching your filter criteria will appear here."
          />
        </div>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low text-label-sm uppercase text-on-surface-variant">
                  <th className="py-3 px-space-md whitespace-nowrap">
                    Timestamp
                  </th>
                  <th className="py-3 px-space-md whitespace-nowrap">Actor</th>
                  <th className="py-3 px-space-md whitespace-nowrap">Action</th>
                  <th className="py-3 px-space-md whitespace-nowrap">Entity</th>
                  <th className="py-3 px-space-md">Summary</th>
                  <th className="py-3 px-space-md text-right whitespace-nowrap">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container/60">
                {items.map((ev) => {
                  const entityHref = getEntityHref(ev);
                  return (
                    <tr
                      key={ev.id}
                      className="hover:bg-surface-container-low/60 transition-colors"
                    >
                      <td className="py-3.5 px-space-md text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                        {formatDateTime(ev.timestamp)}
                      </td>
                      <td className="py-3.5 px-space-md whitespace-nowrap">
                        <div className="flex items-center gap-space-xs">
                          <span className="text-title-md text-on-surface">
                            {ev.actorName}
                          </span>
                          <RoleBadge role={ev.actorRole} />
                        </div>
                        <div className="text-label-sm text-on-surface-variant">
                          {ev.actorEmail}
                        </div>
                      </td>
                      <td className="py-3.5 px-space-md whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-surface-container text-on-surface text-label-md">
                          {ACTION_LABELS[ev.action] ?? ev.action}
                        </span>
                      </td>
                      <td className="py-3.5 px-space-md whitespace-nowrap">
                        <div className="text-label-sm text-on-surface-variant">
                          {ENTITY_LABELS[ev.entityType] ?? ev.entityType}
                        </div>
                        {entityHref ? (
                          <Link
                            href={entityHref}
                            className="text-label-lg text-primary hover:underline"
                          >
                            {ev.entityReference}
                          </Link>
                        ) : (
                          <span className="text-label-lg text-on-surface">
                            {ev.entityReference}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-space-md text-body-sm text-on-surface min-w-[240px]">
                        {ev.summary}
                      </td>
                      <td className="py-3.5 px-space-md text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={() => setSelectedEvent(ev)}
                        >
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="bg-surface-container-low px-space-md py-3 flex items-center justify-between">
            <span className="text-body-sm text-on-surface-variant tabular-nums">
              Page {page} of {totalPages} ({formatInteger(data?.total ?? 0)}{' '}
              events)
            </span>
            <div className="flex items-center gap-space-xs">
              <Button
                size="sm"
                variant="surface"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="surface"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Event Metadata Modal */}
      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={
          selectedEvent
            ? ACTION_LABELS[selectedEvent.action] ?? selectedEvent.action
            : 'Audit Event'
        }
        subtitle={
          selectedEvent
            ? `${selectedEvent.entityReference} • ${formatDateTime(selectedEvent.timestamp)}`
            : undefined
        }
        footer={
          <Button
            variant="primary-container"
            onClick={() => setSelectedEvent(null)}
          >
            Close
          </Button>
        }
      >
        {selectedEvent && (
          <div className="flex flex-col gap-space-md text-body-sm">
            <div className="grid grid-cols-2 gap-space-sm bg-surface-container-low p-space-md rounded-xl">
              <div>
                <span className="text-label-sm uppercase text-on-surface-variant block">
                  Actor
                </span>
                <span className="text-title-md text-on-surface">
                  {selectedEvent.actorName} ({selectedEvent.actorRole})
                </span>
              </div>
              <div>
                <span className="text-label-sm uppercase text-on-surface-variant block">
                  IP Address
                </span>
                <span className="text-title-md text-on-surface font-mono">
                  {selectedEvent.ipAddress ?? '—'}
                </span>
              </div>
            </div>
            <div>
              <span className="text-label-sm uppercase text-on-surface-variant block mb-1">
                Summary
              </span>
              <p className="text-on-surface">{selectedEvent.summary}</p>
            </div>
            {selectedEvent.metadata && (
              <div>
                <span className="text-label-sm uppercase text-on-surface-variant block mb-1">
                  Event Metadata
                </span>
                <pre className="p-space-md rounded-xl bg-surface-container-low text-label-sm font-mono overflow-x-auto text-on-surface">
                  {JSON.stringify(selectedEvent.metadata, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
