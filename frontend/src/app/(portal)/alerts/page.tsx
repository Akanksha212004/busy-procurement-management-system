'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { alertsService, getErrorMessage } from '@/src/services/api';
import type {
  AlertStatusFilter,
  OverdueAlert,
  OverdueAlertPage,
} from '@/src/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  useToast,
} from '@/src/components/ui';
import { formatCurrency, formatInteger } from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';

const PAGE_SIZE = 10;

const DUE_SOURCE_LABELS: Record<OverdueAlert['dueDateSource'], string> = {
  NEEDED_BY: 'Needed-by date',
  EXPECTED_DELIVERY_DATE: 'Expected delivery date',
  BOTH: 'Needed-by & expected date',
};

export default function OverdueAlertsPage() {
  const { showToast } = useToast();

  const [status, setStatus] = useState<AlertStatusFilter>('active');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<OverdueAlertPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await alertsService.list({
        status,
        page,
        pageSize: PAGE_SIZE,
      });
      setData(res.data);
    } catch (err) {
      setData(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [status, page]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const handleDismiss = async (alert: OverdueAlert) => {
    const comment = window.prompt(
      `Optional comment for dismissing ${alert.requisitionNumber}:`,
      ''
    );
    if (comment === null) return; // user cancelled

    setBusyId(alert.requisitionId);
    try {
      await alertsService.dismiss(alert.requisitionId, {
        comment: comment.trim() || null,
      });
      showToast({
        message: `Alert for ${alert.requisitionNumber} dismissed.`,
        tone: 'success',
      });
      await loadAlerts();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyId(null);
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
            Delivery SLA Monitor
          </span>
          <h1 className="text-headline-lg text-on-surface">
            Overdue Delivery Alerts
          </h1>
        </div>
        <Button
          variant="primary-container"
          icon="refresh"
          onClick={() => void loadAlerts()}
        >
          Refresh Alerts
        </Button>
      </div>

      {/* KPI Strip */}
      {loading && !data ? (
        <LoadingKpiGridSkeleton count={3} />
      ) : summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter">
          <KpiCard
            variant="compact"
            label="Active Alerts"
            value={formatInteger(summary.active)}
            valueClassName="text-error"
            subtext="Overdue ordered requisitions"
            icon="notifications_active"
            iconTone="error"
          />
          <KpiCard
            variant="compact"
            label="Dismissed Alerts"
            value={formatInteger(summary.dismissed)}
            subtext="Acknowledged by approvers"
            icon="check_circle"
            iconTone="secondary"
          />
          <KpiCard
            variant="compact"
            label="Total Overdue"
            value={formatInteger(summary.active + summary.dismissed)}
            subtext="Visible in your scope"
            icon="schedule"
            iconTone="tertiary"
          />
        </div>
      ) : null}

      {/* Filter Toolbar */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-wrap items-center justify-between gap-space-md">
        <div
          className="flex items-center gap-1 bg-surface-container-low p-1 rounded-xl"
          role="tablist"
          aria-label="Filter alerts by status"
        >
          {(['active', 'dismissed', 'all'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={status === tab}
              onClick={() => {
                setStatus(tab);
                setPage(1);
              }}
              className={`px-space-md py-1.5 rounded-lg text-label-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                status === tab
                  ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {tab}
            </button>
          ))}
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
          endpoint="GET /alerts/overdue-deliveries"
          onRetry={() => void loadAlerts()}
        />
      ) : items.length === 0 ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="check_circle"
            title="No overdue alerts found"
            description="No overdue delivery alerts match your selected filter."
          />
        </div>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div className="divide-y divide-surface-container">
            {items.map((alert) => {
              const isBusy = busyId === alert.requisitionId;

              return (
                <div
                  key={alert.requisitionId}
                  className="p-space-lg flex flex-col lg:flex-row lg:items-center justify-between gap-space-md hover:bg-surface-container-low/50 transition-colors"
                >
                  <div className="flex flex-col gap-space-xs min-w-0">
                    <div className="flex flex-wrap items-center gap-space-sm">
                      <span
                        className={`px-2 py-0.5 rounded-full text-label-sm font-medium ${
                          alert.status === 'ACTIVE'
                            ? 'bg-error-container text-on-error-container'
                            : 'bg-surface-container-high text-on-surface-variant'
                        }`}
                      >
                        {alert.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-label-sm bg-surface-container text-on-surface">
                        {alert.priority}
                      </span>
                      <span className="text-label-md text-primary font-semibold">
                        {alert.requisitionNumber}
                      </span>
                      <span className="text-label-md text-on-surface-variant">
                        • {alert.vendorName}
                      </span>
                    </div>

                    <h2 className="text-title-md text-on-surface">
                      {alert.title}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-space-md gap-y-1 text-label-md text-on-surface-variant pt-1">
                      <span>Requester: {alert.requester.name}</span>
                      <span>• {alert.department}</span>
                      <span className="tabular-nums">
                        • {alert.openLines} open line
                        {alert.openLines === 1 ? '' : 's'} (
                        {formatCurrency(alert.outstandingValue)})
                      </span>
                      <span className="text-error tabular-nums">
                        • {alert.daysOverdue}d overdue (Due{' '}
                        {formatDisplayDate(alert.dueDate)} —{' '}
                        {DUE_SOURCE_LABELS[alert.dueDateSource]})
                      </span>
                    </div>

                    {alert.dismissal && (
                      <p className="text-body-sm text-on-surface-variant pt-1">
                        Dismissed by {alert.dismissal.dismissedBy.name} on{' '}
                        {formatDisplayDate(alert.dismissal.dismissedAt)}
                        {alert.dismissal.comment
                          ? ` — "${alert.dismissal.comment}"`
                          : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-space-xs shrink-0">
                    {alert.status === 'ACTIVE' && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon="check"
                        disabled={isBusy}
                        onClick={() => void handleDismiss(alert)}
                      >
                        {isBusy ? 'Dismissing...' : 'Dismiss'}
                      </Button>
                    )}
                    <Link
                      href={`/requisitions/${encodeURIComponent(
                        alert.requisitionId
                      )}`}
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