'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { alertsService, getErrorMessage } from '@/src/services/api';
import type {
  AlertCategory,
  AlertFilterParams,
  AlertSeverity,
  AlertsListResponse,
  AlertStatus,
  OverdueAlert,
} from '@/src/types';
import {
  AlertSeverityBadge,
  AlertStatusBadge,
  Button,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  useToast,
} from '@/src/components/ui';
import {
  formatCompactCurrency,
  formatCurrency,
  formatInteger,
} from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';
import { triggerFileDownload } from '@/src/lib/csv';

const PAGE_SIZE = 10;

const CATEGORY_LABELS: Record<AlertCategory, string> = {
  APPROVAL_OVERDUE: 'Approval Overdue',
  DELIVERY_OVERDUE: 'Delivery Overdue',
  COMPLIANCE_HOLD: 'Compliance Hold',
  INVOICE_VARIANCE: 'Invoice Variance',
  BUDGET_THRESHOLD: 'Budget Threshold',
};

export default function OverdueAlertsPage() {
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [severity, setSeverity] = useState<AlertSeverity | 'ALL'>('ALL');
  const [category, setCategory] = useState<AlertCategory | 'ALL'>('ALL');
  const [status, setStatus] = useState<AlertStatus | 'ALL'>('OPEN');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AlertsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const queryParams = useMemo<AlertFilterParams>(
    () => ({
      search: debouncedSearch || undefined,
      severity,
      category,
      status,
      page,
      pageSize: PAGE_SIZE,
    }),
    [debouncedSearch, severity, category, status, page]
  );

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await alertsService.list(queryParams);
      setData(res.data);
    } catch (err) {
      setData(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const handleAcknowledge = async (alert: OverdueAlert) => {
    setBusyId(alert.id);
    try {
      await alertsService.acknowledge(alert.id);
      showToast({
        message: `Alert for ${alert.referenceNumber} acknowledged.`,
        tone: 'success',
      });
      await loadAlerts();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendReminder = async (alert: OverdueAlert) => {
    setBusyId(alert.id);
    try {
      await alertsService.sendReminder(alert.id);
      showToast({
        message: `Reminder sent to ${alert.assignedToName} for ${alert.referenceNumber}.`,
        tone: 'success',
      });
      await loadAlerts();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = await alertsService.exportCsv(queryParams);
      triggerFileDownload(
        blob,
        `overdue-alerts-${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast({ message: 'Overdue alerts CSV exported.', tone: 'success' });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const summary = data?.summary;
  const items = data?.items ?? [];
  const totalPages = Math.max(1, data?.totalPages ?? 1);

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <span className="text-label-sm uppercase tracking-wider text-on-error-container bg-error-container px-space-sm py-space-xs rounded-full w-fit">
            SLA &amp; Bottleneck Monitor
          </span>
          <h1 className="text-headline-lg text-on-surface">Overdue Alerts</h1>
        </div>
        <div className="flex items-center gap-space-sm">
          <Button
            variant="surface"
            icon="download"
            disabled={exporting}
            onClick={() => void handleExportCsv()}
          >
            {exporting ? 'Exporting...' : 'Export CSV'}
          </Button>
          <Button
            variant="primary-container"
            icon="refresh"
            onClick={() => void loadAlerts()}
          >
            Refresh Alerts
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
            label="Open Alerts"
            value={formatInteger(summary.totalOpen)}
            subtext="Requiring intervention"
            icon="notifications_active"
            iconTone="error"
          />
          <KpiCard
            variant="compact"
            label="Critical Severity"
            value={formatInteger(summary.criticalCount)}
            valueClassName="text-error"
            subtext={`${summary.highCount} high • ${summary.warningCount} warning`}
            icon="priority_high"
            iconTone="error"
          />
          <KpiCard
            variant="compact"
            label="At-Risk Spend"
            value={formatCompactCurrency(summary.totalAtRiskAmount)}
            subtext="Pending overdue items"
            icon="payments"
            iconTone="tertiary"
          />
          <KpiCard
            variant="compact"
            label="Avg. Overdue Age"
            value={`${summary.avgOverdueDays.toFixed(1)} Days`}
            subtext="Past target SLA"
            icon="schedule"
            iconTone="secondary"
          />
        </div>
      ) : null}

      {/* Filter Toolbar */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-wrap items-center gap-space-sm flex-1 min-w-0">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Icon
              name="search"
              className="absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference ID, assignee, department..."
              aria-label="Search overdue alerts"
              className="w-full h-[38px] pl-10 pr-3 rounded-xl bg-surface-container-low text-on-surface text-body-sm placeholder:text-on-surface-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div
            className="flex items-center gap-1 bg-surface-container-low p-1 rounded-xl"
            role="tablist"
            aria-label="Filter alerts by severity"
          >
            {(['ALL', 'CRITICAL', 'HIGH', 'WARNING'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                role="tab"
                aria-selected={severity === sev}
                onClick={() => {
                  setSeverity(sev);
                  setPage(1);
                }}
                className={`px-space-sm py-1 rounded-lg text-label-md transition-colors cursor-pointer whitespace-nowrap ${
                  severity === sev
                    ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {sev === 'ALL' ? 'All' : sev}
              </button>
            ))}
          </div>

          <div className="relative">
            <select
              aria-label="Filter by alert category"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value as AlertCategory | 'ALL');
                setPage(1);
              }}
              className="h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none"
            >
              <option value="ALL">Category: All</option>
              {(Object.keys(CATEGORY_LABELS) as AlertCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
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
              aria-label="Filter by alert status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as AlertStatus | 'ALL');
                setPage(1);
              }}
              className="h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none"
            >
              <option value="ALL">Status: All</option>
              <option value="OPEN">Open</option>
              <option value="ACKNOWLEDGED">Acknowledged</option>
              <option value="RESOLVED">Resolved</option>
            </select>
            <Icon
              name="expand_more"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
            />
          </div>
        </div>
      </div>

      {/* Alerts List */}
      {loading ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={5} />
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Overdue Alerts"
          message={error}
          endpoint="GET /alerts"
          onRetry={() => void loadAlerts()}
        />
      ) : items.length === 0 ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="check_circle"
            title="No overdue alerts found"
            description="No SLA violations or procurement bottlenecks match your active filters."
          />
        </div>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="divide-y divide-surface-container">
            {items.map((alert) => {
              const targetHref =
                alert.referenceType === 'PURCHASE_ORDER'
                  ? `/receiving?po=${encodeURIComponent(alert.referenceId)}`
                  : `/requisitions/${encodeURIComponent(alert.referenceId)}`;
              const isBusy = busyId === alert.id;

              return (
                <div
                  key={alert.id}
                  className="p-space-lg flex flex-col lg:flex-row lg:items-center justify-between gap-space-md hover:bg-surface-container-low/50 transition-colors"
                >
                  <div className="flex flex-col gap-space-xs min-w-0">
                    <div className="flex flex-wrap items-center gap-space-sm">
                      <AlertSeverityBadge severity={alert.severity} />
                      <AlertStatusBadge status={alert.status} />
                      <span className="text-label-md text-on-surface-variant">
                        {CATEGORY_LABELS[alert.category]}
                      </span>
                      <span className="text-label-md text-primary font-semibold">
                        {alert.referenceNumber}
                      </span>
                    </div>
                    <h2 className="text-title-md text-on-surface">
                      {alert.title}
                    </h2>
                    <p className="text-body-sm text-on-surface-variant">
                      {alert.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-space-md gap-y-1 text-label-md text-on-surface-variant pt-1">
                      <span>Assigned: {alert.assignedToName}</span>
                      <span>• {alert.department}</span>
                      <span className="tabular-nums">
                        • {formatCurrency(alert.amount)}
                      </span>
                      <span className="text-error tabular-nums">
                        • {alert.daysOverdue}d overdue (Due{' '}
                        {formatDisplayDate(alert.dueDate)})
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-space-xs shrink-0">
                    {alert.status === 'OPEN' && (
                      <>
                        <Button
                          size="sm"
                          variant="subtle"
                          icon="notifications"
                          disabled={isBusy}
                          onClick={() => void handleSendReminder(alert)}
                        >
                          Remind
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          icon="check"
                          disabled={isBusy}
                          onClick={() => void handleAcknowledge(alert)}
                        >
                          Acknowledge
                        </Button>
                      </>
                    )}
                    <Link
                      href={targetHref}
                      className="inline-flex items-center gap-1 px-space-md py-1.5 rounded-lg bg-primary-container text-on-primary text-label-md hover:bg-primary transition-colors whitespace-nowrap"
                    >
                      Inspect
                      <Icon name="chevron_right" className="text-base" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-surface-container-low px-space-md py-3 flex items-center justify-between">
            <span className="text-body-sm text-on-surface-variant tabular-nums">
              Page {page} of {totalPages} ({formatInteger(data?.total ?? 0)}{' '}
              alerts)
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
    </div>
  );
}
