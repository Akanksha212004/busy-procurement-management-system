'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RouteGuard } from '@/src/components/layout';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  StatusBadge,
} from '@/src/components/ui';
import { dashboardService, getErrorMessage } from '@/src/services/api';
import type { RequesterDashboard, RequisitionStatus } from '@/src/types';
import { formatCurrency, formatInteger } from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';

type QuickStatusFilter = 'ALL' | 'SUBMITTED' | 'APPROVED' | 'DRAFT';

const FILTER_TABS: { value: QuickStatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'DRAFT', label: 'Draft' },
];

const STATUS_BARS: Array<{
  key: RequisitionStatus;
  label: string;
  text: string;
  bar: string;
}> = [
  { key: 'APPROVED', label: 'Approved', text: 'text-primary', bar: 'bg-primary-container' },
  { key: 'SUBMITTED', label: 'Submitted', text: 'text-tertiary', bar: 'bg-tertiary-container' },
  { key: 'ORDERED', label: 'Ordered', text: 'text-secondary', bar: 'bg-secondary' },
  { key: 'RECEIVED', label: 'Received', text: 'text-primary', bar: 'bg-primary' },
  { key: 'REJECTED', label: 'Rejected', text: 'text-error', bar: 'bg-error' },
];

function RequesterDashboardContent() {
  const router = useRouter();

  const [data, setData] = useState<RequesterDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<QuickStatusFilter>('ALL');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await dashboardService.requester();
      setData(response.data);
    } catch (err) {
      setData(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const filteredRequests = useMemo(() => {
    if (!data) return [];
    if (statusFilter === 'ALL') return data.recent;
    return data.recent.filter((req) => req.status === statusFilter);
  }, [data, statusFilter]);

  const totalCount = data?.totals.requisitions ?? 0;

  return (
    <div className="flex flex-col w-full">
      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-md mb-space-lg">
        <div>
          <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-lg inline-block mb-space-xs">
            Procurement Portal
          </span>
          <h1 className="text-headline-lg text-on-surface">
            Requester Dashboard
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <Button
            variant="surface"
            icon="refresh"
            onClick={() => void loadDashboard()}
          >
            Refresh
          </Button>
          <Link
            href="/requisitions/new"
            className="inline-flex items-center gap-space-sm px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg shadow-sm hover:bg-primary transition-all whitespace-nowrap"
          >
            <Icon name="add" className="text-lg" />
            New Requisition
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col gap-space-xl">
          <LoadingKpiGridSkeleton count={4} />
          <div className="bg-surface-container-lowest rounded-xl shadow-sm">
            <LoadingTableSkeleton rows={6} />
          </div>
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Requester Dashboard"
          message={error}
          endpoint="GET /dashboard/requester"
          onRetry={() => void loadDashboard()}
        />
      ) : !data ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="receipt_long"
            title="No requisition activity yet"
            description="Once you submit or save purchase requisitions, your metrics and recent requests will appear here."
            action={
              <Link
                href="/requisitions/new"
                className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
              >
                <Icon name="add" className="text-lg" />
                Create First Requisition
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter mb-space-xl">
            <KpiCard
              label="Total Requisitions"
              value={formatInteger(data.totals.requisitions)}
              icon="receipt_long"
              iconTone="primary"
              subtext={`${formatInteger(data.totals.archived)} archived`}
            />

            <KpiCard
              label="Pending Approval"
              value={formatInteger(data.byStatus.SUBMITTED.count)}
              icon="hourglass_top"
              iconTone="tertiary"
              subtext={formatCurrency(data.byStatus.SUBMITTED.amount)}
            />

            <KpiCard
              label="Open Commitments"
              value={formatCurrency(data.commitments.open.outstandingValue)}
              icon="verified"
              iconTone="secondary"
              subtext={`${formatInteger(data.commitments.overdue.requisitions)} overdue`}
            />

            <KpiCard
              label="Saved Drafts"
              value={formatInteger(data.byStatus.DRAFT.count)}
              icon="edit_document"
              iconTone="neutral"
              subtext={formatCurrency(data.byStatus.DRAFT.amount)}
            />
          </div>

          {/* Main 2-Column Content Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter items-start">
            {/* Left 8 cols: Recent Requests Table */}
            <div className="lg:col-span-8 bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden">
              <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md">
                <div>
                  <h2 className="text-headline-sm text-on-surface">
                    Recent Requests
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Track your submitted purchase requisitions and approval
                    stages
                  </p>
                </div>
                <div
                  className="flex items-center bg-surface-container-low rounded-lg p-1"
                  role="tablist"
                  aria-label="Filter recent requests by status"
                >
                  {FILTER_TABS.map((tab) => {
                    const active = statusFilter === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setStatusFilter(tab.value)}
                        className={`px-space-sm py-1 rounded-md text-label-md transition-all cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-surface-container-lowest text-on-surface shadow-sm'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredRequests.length === 0 ? (
                <EmptyState
                  icon="filter_list_off"
                  title="No matching requisitions"
                  description="There are no recent requisitions matching this status filter."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface-container-low">
                        <th className="py-space-sm px-space-lg text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                          Requisition ID
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant">
                          Title
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant">
                          Vendor
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant text-right">
                          Amount
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                          Needed-By
                        </th>
                        <th className="py-space-sm px-space-lg text-label-sm uppercase text-on-surface-variant">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRequests.map((req, idx) => (
                        <tr
                          key={req.id}
                          onClick={() =>
                            router.push(
                              `/requisitions/${encodeURIComponent(req.id)}`
                            )
                          }
                          className={`hover:bg-surface-container-low/60 transition-colors cursor-pointer ${
                            idx % 2 === 1 ? 'bg-surface-container-low/20' : ''
                          }`}
                        >
                          <td className="py-space-md px-space-lg text-label-md text-primary whitespace-nowrap">
                            {req.requisitionNumber}
                          </td>
                          <td className="py-space-md px-space-md text-title-md text-on-surface min-w-0 max-w-xs truncate">
                            {req.title}
                          </td>
                          <td className="py-space-md px-space-md text-body-sm text-on-surface-variant whitespace-nowrap">
                            {req.vendorName || '—'}
                          </td>
                          <td className="py-space-md px-space-md text-title-md text-on-surface text-right whitespace-nowrap tabular-nums">
                            {formatCurrency(req.totalAmount)}
                          </td>
                          <td className="py-space-md px-space-md text-body-sm text-on-surface-variant whitespace-nowrap">
                            {req.neededBy ? formatDisplayDate(req.neededBy) : '—'}
                          </td>
                          <td className="py-space-md px-space-lg whitespace-nowrap">
                            <StatusBadge status={req.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="p-space-md px-space-lg bg-surface-container-low/40 flex items-center justify-between">
                <span className="text-body-sm text-on-surface-variant tabular-nums">
                  Showing {filteredRequests.length} of {formatInteger(totalCount)}{' '}
                  requisitions
                </span>
                <Link
                  href="/requisitions"
                  className="inline-flex items-center gap-1 text-label-lg text-primary hover:text-on-primary-fixed-variant transition-colors"
                >
                  View all requisitions
                  <Icon name="arrow_forward" className="text-base" />
                </Link>
              </div>
            </div>

            {/* Right 4 cols: Status Summary + Recent Rejections */}
            <div className="lg:col-span-4 flex flex-col gap-gutter">
              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm">
                <div className="flex items-center justify-between mb-space-md">
                  <div>
                    <h2 className="text-headline-sm text-on-surface">
                      Status Summary
                    </h2>
                    <p className="text-body-sm text-on-surface-variant">
                      Distribution across {formatInteger(totalCount)} requests
                    </p>
                  </div>
                  <Icon
                    name="donut_large"
                    className="text-on-surface-variant"
                  />
                </div>
                <div className="flex flex-col gap-space-md">
                  {STATUS_BARS.map((item) => {
                    const count = data.byStatus[item.key]?.count ?? 0;
                    const pct =
                      totalCount > 0 ? Math.round((count / totalCount) * 100) : 0;
                    return (
                      <div key={item.key}>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-label-md text-on-surface">
                            {item.label} ({count})
                          </span>
                          <span
                            className={`text-label-md tabular-nums ${item.text}`}
                          >
                            {pct}%
                          </span>
                        </div>
                        <div className="w-full h-2 bg-surface-container rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${item.bar}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm">
                <div className="flex items-center justify-between mb-space-md">
                  <h2 className="text-headline-sm text-on-surface">
                    Recent Rejections
                  </h2>
                  <span className="px-space-sm py-0.5 rounded-full bg-error-container text-on-error-container text-label-sm tabular-nums">
                    {data.recentRejections.length}
                  </span>
                </div>

                {data.recentRejections.length === 0 ? (
                  <p className="text-body-sm text-on-surface-variant">
                    No recently rejected requisitions.
                  </p>
                ) : (
                  <div className="flex flex-col gap-space-sm">
                    {data.recentRejections.map((item) => (
                      <Link
                        key={item.id}
                        href={`/requisitions/${encodeURIComponent(item.id)}`}
                        className="p-space-md rounded-xl bg-error-container/40 hover:bg-error-container/70 transition-colors flex items-start justify-between gap-space-sm"
                      >
                        <div className="min-w-0">
                          <span className="text-label-sm text-on-error-container font-semibold">
                            {item.requisitionNumber}
                          </span>
                          <p className="text-title-md text-on-surface truncate">
                            {item.title}
                          </p>
                          {item.reason && (
                            <p className="text-body-sm text-on-error-container truncate">
                              {item.reason}
                            </p>
                          )}
                        </div>
                        <Icon
                          name="chevron_right"
                          className="text-on-error-container shrink-0"
                        />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function RequesterDashboardPage() {
  return (
    <RouteGuard allowedRoles={['REQUESTER']}>
      <RequesterDashboardContent />
    </RouteGuard>
  );
}