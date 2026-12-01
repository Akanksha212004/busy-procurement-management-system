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
  useToast,
} from '@/src/components/ui';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type { RequesterDashboardSummary, RequisitionStatus } from '@/src/types';
import { formatCurrency, formatInteger } from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';
import { triggerFileDownload } from '@/src/lib/csv';

type QuickStatusFilter = 'ALL' | 'PENDING_APPROVAL' | 'APPROVED' | 'DRAFT';

const FILTER_TABS: { value: QuickStatusFilter; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'PENDING_APPROVAL', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'DRAFT', label: 'Draft' },
];

const BAR_TONE_CLASSES: Record<
  'primary' | 'tertiary' | 'secondary' | 'error',
  { text: string; bar: string }
> = {
  primary: { text: 'text-primary', bar: 'bg-primary-container' },
  tertiary: { text: 'text-tertiary', bar: 'bg-tertiary-container' },
  secondary: { text: 'text-secondary', bar: 'bg-secondary' },
  error: { text: 'text-error', bar: 'bg-error' },
};

function RequesterDashboardContent() {
  const router = useRouter();
  const { showToast } = useToast();

  const [summary, setSummary] = useState<RequesterDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<QuickStatusFilter>('ALL');
  const [exporting, setExporting] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await requisitionsService.getRequesterSummary();
      setSummary(response.data);
    } catch (err) {
      setSummary(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const filteredRequests = useMemo(() => {
    if (!summary) return [];
    if (statusFilter === 'ALL') return summary.recentRequests;
    return summary.recentRequests.filter(
      (req) => req.status === (statusFilter as RequisitionStatus)
    );
  }, [summary, statusFilter]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = await requisitionsService.exportCsv({ mineOnly: true });
      triggerFileDownload(
        blob,
        `my-requisitions-${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast({
        message: 'Requester requisitions CSV exported.',
        tone: 'success',
      });
    } catch (err) {
      showToast({
        message: getErrorMessage(err),
        tone: 'error',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col w-full">
      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-md mb-space-lg">
        <div>
          <div className="flex items-center gap-space-sm mb-space-xs">
            <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-lg">
              Procurement Portal
            </span>
            {summary?.fiscalPeriod && (
              <span className="text-label-sm text-on-surface-variant">
                • {summary.fiscalPeriod}
              </span>
            )}
          </div>
          <h1 className="text-headline-lg text-on-surface">
            Requester Dashboard
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <Button
            variant="surface"
            icon="download"
            disabled={exporting}
            onClick={() => void handleExportCsv()}
          >
            {exporting ? 'Exporting...' : 'Export CSV'}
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
          endpoint="GET /dashboard/requester/summary"
          onRetry={() => void loadDashboard()}
        />
      ) : !summary ? (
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
              value={formatInteger(summary.totalRequisitions)}
              icon="receipt_long"
              iconTone="primary"
              badge={
                <span className="inline-flex items-center gap-1 text-label-sm text-primary bg-primary-fixed/60 px-space-sm py-0.5 rounded-full">
                  <Icon name="trending_up" className="text-sm" />
                  {summary.totalRequisitionsDelta}
                </span>
              }
              subtext="vs. last quarter"
            />

            <KpiCard
              label="Pending Approvals"
              value={formatInteger(summary.pendingApprovals)}
              icon="hourglass_top"
              iconTone="tertiary"
              badge={
                <span className="inline-flex items-center gap-1 text-label-sm text-tertiary bg-tertiary-fixed/60 px-space-sm py-0.5 rounded-full">
                  <Icon name="schedule" className="text-sm" />
                  {summary.urgentPendingCount} urgent
                </span>
              }
              subtext={`Avg. ${summary.avgWaitDays} wait`}
            />

            <KpiCard
              label="Approved This Month"
              value={formatCurrency(summary.approvedThisMonthAmount)}
              icon="verified"
              iconTone="secondary"
              badge={
                <span className="inline-flex items-center gap-1 text-label-sm text-primary bg-primary-fixed/60 px-space-sm py-0.5 rounded-full">
                  <Icon name="arrow_upward" className="text-sm" />
                  {summary.approvedDelta}
                </span>
              }
              subtext={`${summary.budgetPercentage} of budget`}
            />

            <KpiCard
              label="Saved Drafts"
              value={formatInteger(summary.savedDraftsCount)}
              icon="edit_document"
              iconTone="neutral"
              badge={
                <span className="inline-flex items-center gap-1 text-label-sm text-on-surface-variant bg-surface-container px-space-sm py-0.5 rounded-full">
                  Ready to submit
                </span>
              }
              subtext="Editable drafts"
            />
          </div>

          {/* Main 2-Column Content Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter items-start">
            {/* Left 8 cols: Recent Requests Table */}
            <div className="lg:col-span-8 bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden">
              <div className="p-space-lg flex flex-col sm:flex-row sm:items-center justify-between gap-space-md bg-surface-container-lowest">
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
                            {req.vendorName}
                          </td>
                          <td className="py-space-md px-space-md text-title-md text-on-surface text-right whitespace-nowrap tabular-nums">
                            {formatCurrency(req.totalAmount)}
                          </td>
                          <td className="py-space-md px-space-md text-body-sm text-on-surface-variant whitespace-nowrap">
                            {formatDisplayDate(req.neededByDate)}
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
                  Showing {filteredRequests.length} of{' '}
                  {formatInteger(summary.totalRequisitions)} requisitions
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

            {/* Right 4 cols: Status Summary + Drafts & Action Needed */}
            <div className="lg:col-span-4 flex flex-col gap-gutter">
              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm">
                <div className="flex items-center justify-between mb-space-md">
                  <div>
                    <h2 className="text-headline-sm text-on-surface">
                      Status Summary
                    </h2>
                    <p className="text-body-sm text-on-surface-variant">
                      Distribution across {formatInteger(summary.totalRequisitions)}{' '}
                      requests
                    </p>
                  </div>
                  <Icon
                    name="donut_large"
                    className="text-on-surface-variant"
                  />
                </div>
                {summary.statusDistribution.length === 0 ? (
                  <p className="text-body-sm text-on-surface-variant">
                    No distribution data available.
                  </p>
                ) : (
                  <div className="flex flex-col gap-space-md">
                    {summary.statusDistribution.map((item) => {
                      const tone = BAR_TONE_CLASSES[item.tone];
                      return (
                        <div key={item.label}>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-label-md text-on-surface">
                              {item.label}
                            </span>
                            <span
                              className={`text-label-md tabular-nums ${tone.text}`}
                            >
                              {item.percentage}%
                            </span>
                          </div>
                          <div className="w-full h-2 bg-surface-container rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${tone.bar}`}
                              style={{
                                width: `${Math.min(100, Math.max(0, item.percentage))}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm">
                <div className="flex items-center justify-between mb-space-md">
                  <h2 className="text-headline-sm text-on-surface">
                    Drafts &amp; Action Needed
                  </h2>
                  <span className="px-space-sm py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed-variant text-label-sm tabular-nums">
                    {summary.actionItems.length} Items
                  </span>
                </div>

                {summary.actionItems.length === 0 ? (
                  <p className="text-body-sm text-on-surface-variant">
                    No pending drafts or returned requisitions.
                  </p>
                ) : (
                  <div className="flex flex-col gap-space-sm">
                    {summary.actionItems.map((item) => {
                      const isActionNeeded = item.type === 'ACTION_NEEDED';
                      const targetHref = isActionNeeded
                        ? `/requisitions/${encodeURIComponent(item.requisitionId)}`
                        : `/requisitions/${encodeURIComponent(item.requisitionId)}/edit`;
                      return (
                        <Link
                          key={item.id}
                          href={targetHref}
                          className={`p-space-md rounded-xl transition-colors flex items-start justify-between gap-space-sm group ${
                            isActionNeeded
                              ? 'bg-error-container/40 hover:bg-error-container/70'
                              : 'bg-surface-container-low hover:bg-surface-container'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-space-xs mb-0.5">
                              <span
                                className={`text-label-sm ${
                                  isActionNeeded
                                    ? 'text-on-error-container'
                                    : 'text-on-surface-variant'
                                }`}
                              >
                                {isActionNeeded ? 'ACTION NEEDED' : 'DRAFT'}
                              </span>
                              <span
                                className={`text-label-sm ${
                                  isActionNeeded
                                    ? 'text-on-error-container/70'
                                    : 'text-outline'
                                }`}
                              >
                                • {item.requisitionNumber}
                              </span>
                            </div>
                            <p className="text-title-md text-on-surface truncate">
                              {item.title}
                            </p>
                            <p
                              className={`text-body-sm ${
                                isActionNeeded
                                  ? 'text-on-error-container'
                                  : 'text-on-surface-variant'
                              }`}
                            >
                              {item.subtitle}
                            </p>
                          </div>
                          <Icon
                            name={isActionNeeded ? 'edit' : 'arrow_forward_ios'}
                            className={
                              isActionNeeded
                                ? 'text-on-error-container'
                                : 'text-on-surface-variant group-hover:text-primary transition-colors'
                            }
                          />
                        </Link>
                      );
                    })}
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
