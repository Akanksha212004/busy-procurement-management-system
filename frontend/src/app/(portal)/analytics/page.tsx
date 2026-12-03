'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import Link from 'next/link';
import { RouteGuard } from '@/src/components/layout';
import { analyticsService, getErrorMessage } from '@/src/services/api';
import type {
  OverdueCommitmentsPage,
  SpendResult,
  StatusDistribution,
  TrendsResult,
} from '@/src/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  PriorityBadge,
  useToast,
} from '@/src/components/ui';
import {
  formatCompactCurrency,
  formatCurrency,
  formatInteger,
} from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';
import { triggerFileDownload } from '@/src/lib/csv';

const WEEK_OPTIONS = [4, 8, 12, 26] as const;

const CHART_COLORS = [
  '#004ac6',
  '#006a6a',
  '#7c4dff',
  '#d97706',
  '#dc2626',
  '#434655',
];

function AnalyticsDashboardContent() {
  const { showToast } = useToast();

  const [weeks, setWeeks] = useState<number>(8);
  const [trends, setTrends] = useState<TrendsResult | null>(null);
  const [spend, setSpend] = useState<SpendResult | null>(null);
  const [distribution, setDistribution] = useState<StatusDistribution | null>(
    null
  );
  const [overdue, setOverdue] = useState<OverdueCommitmentsPage | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [trendsRes, spendRes, distRes, overdueRes] = await Promise.all([
        analyticsService.trends(weeks),
        analyticsService.spend(weeks, 6),
        analyticsService.statusDistribution('active'),
        analyticsService.overdueCommitments(1, 5),
      ]);
      setTrends(trendsRes.data);
      setSpend(spendRes.data);
      setDistribution(distRes.data);
      setOverdue(overdueRes.data);
    } catch (err) {
      setTrends(null);
      setSpend(null);
      setDistribution(null);
      setOverdue(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [weeks]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleDownloadReport = async () => {
    setDownloading(true);
    try {
      const blob = await analyticsService.exportOpenCommitments();
      triggerFileDownload(
        blob,
        `open-commitments-${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast({
        message: 'Open commitments CSV report downloaded.',
        tone: 'success',
      });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex flex-col w-full">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-md mb-space-xl">
        <div>
          <div className="flex items-center gap-space-sm mb-space-xs">
            <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-full">
              Analytics
            </span>
            {spend && (
              <span className="text-body-sm text-on-surface-variant">
                {formatDisplayDate(spend.from)} – {formatDisplayDate(spend.to)}
              </span>
            )}
          </div>
          <h1 className="text-headline-lg text-on-surface">
            Procurement Analytics
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm">
          <div className="relative">
            <select
              aria-label="Select analytics window"
              value={weeks}
              onChange={(e) => setWeeks(Number(e.target.value))}
              className="h-10 pl-3 pr-9 rounded-xl bg-surface-container-lowest text-on-surface text-label-lg shadow-sm appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              {WEEK_OPTIONS.map((w) => (
                <option key={w} value={w}>
                  Last {w} Weeks
                </option>
              ))}
            </select>
            <Icon
              name="expand_more"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
            />
          </div>

          <Button
            variant="primary"
            icon="download"
            disabled={downloading}
            onClick={() => void handleDownloadReport()}
          >
            {downloading ? 'Exporting...' : 'Export Open Commitments'}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col gap-space-xl">
          <LoadingKpiGridSkeleton count={4} />
          <div className="bg-surface-container-lowest rounded-card shadow-sm">
            <LoadingTableSkeleton rows={6} />
          </div>
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Procurement Analytics"
          message={error}
          endpoint="GET /analytics/*"
          onRetry={() => void loadAnalytics()}
        />
      ) : !spend || !trends || !distribution ? (
        <div className="bg-surface-container-lowest rounded-card shadow-sm">
          <EmptyState
            icon="bar_chart"
            title="No analytics data available"
            description="Once purchase requisitions and orders are processed, spend trends and commitment metrics will appear here."
          />
        </div>
      ) : (
        <>
          {/* Top Row: 4 KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter mb-space-xl">
            <KpiCard
              variant="analytics"
              radius="card"
              decorativeGlowTone="primary"
              label="Committed Spend"
              value={formatCurrency(spend.summary.committed)}
              icon="payments"
              iconTone="primary"
              subtext={`${formatInteger(spend.summary.orders)} orders`}
            />
            <KpiCard
              variant="analytics"
              radius="card"
              decorativeGlowTone="secondary"
              label="Received Value"
              value={formatCurrency(spend.summary.received)}
              icon="local_shipping"
              iconTone="secondary"
              subtext={`${formatCurrency(spend.summary.outstanding)} outstanding`}
            />
            <KpiCard
              variant="analytics"
              radius="card"
              decorativeGlowTone="primary"
              label="Approved Requisitions"
              value={formatInteger(trends.totals.approved)}
              icon="check_circle"
              iconTone="primary"
              subtext={`${formatInteger(trends.totals.submitted)} submitted • ${formatInteger(trends.totals.rejected)} rejected`}
            />
            <KpiCard
              variant="analytics"
              radius="card"
              decorativeGlowTone="error"
              label="Overdue Commitments"
              value={formatInteger(overdue?.summary.requisitions ?? 0)}
              icon="warning"
              iconTone="error"
              subtext={formatCurrency(overdue?.summary.outstandingValue ?? 0)}
            />
          </div>

          {/* Middle Row: 2 Recharts Chart Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter mb-space-xl">
            {/* Left Chart: Weekly Committed Spend (7 cols) */}
            <div className="lg:col-span-7 bg-surface-container-lowest rounded-card p-space-lg shadow-sm flex flex-col justify-between">
              <div className="mb-space-lg">
                <h2 className="text-headline-sm text-on-surface">
                  Weekly Committed Spend
                </h2>
                <p className="text-body-sm text-on-surface-variant">
                  Total ordered commitment value per week
                </p>
              </div>

              <div className="w-full h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={spend.weekly}
                    margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="#e0e3e5"
                      strokeDasharray="4 4"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="weekStart"
                      axisLine={{ stroke: '#c3c6d7' }}
                      tickLine={false}
                      tick={{ fill: '#434655', fontSize: 11 }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#434655', fontSize: 11 }}
                      tickFormatter={(val: number) =>
                        formatCompactCurrency(val)
                      }
                    />
                    <Tooltip
                      formatter={(value) =>
                        formatCurrency(Number(value ?? 0))
                      }
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #e0e3e5',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="committed"
                      name="Committed Spend"
                      fill="#004ac6"
                      radius={[6, 6, 0, 0]}
                      barSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Right Chart: Spend by Department (5 cols) */}
            <div className="lg:col-span-5 bg-surface-container-lowest rounded-card p-space-lg shadow-sm flex flex-col justify-between">
              <div className="mb-space-md">
                <h2 className="text-headline-sm text-on-surface">
                  Spend by Department
                </h2>
                <p className="text-body-sm text-on-surface-variant">
                  Top departments by committed spend
                </p>
              </div>

              {spend.byDepartment.length === 0 ? (
                <EmptyState
                  icon="pie_chart"
                  title="No department spend data"
                  description="Department spend breakdown will appear once orders are placed."
                />
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-space-lg my-auto">
                  <div className="relative w-44 h-44 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={spend.byDepartment}
                          dataKey="committed"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={72}
                          paddingAngle={3}
                          stroke="none"
                        >
                          {spend.byDepartment.map((entry, idx) => (
                            <Cell
                              key={entry.name}
                              fill={CHART_COLORS[idx % CHART_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value) =>
                            formatCurrency(Number(value ?? 0))
                          }
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-label-sm text-on-surface-variant uppercase">
                        Total
                      </span>
                      <span className="text-title-lg text-on-surface tabular-nums">
                        {formatCompactCurrency(spend.summary.committed)}
                      </span>
                    </div>
                  </div>

                  <div className="flex-1 w-full flex flex-col gap-space-sm">
                    {spend.byDepartment.map((dept, idx) => {
                      const pct =
                        spend.summary.committed > 0
                          ? Math.round(
                              (dept.committed / spend.summary.committed) * 100
                            )
                          : 0;
                      const color = CHART_COLORS[idx % CHART_COLORS.length];
                      return (
                        <div key={dept.name}>
                          <div className="flex items-center justify-between gap-space-xs mb-1">
                            <span className="text-label-lg text-on-surface truncate">
                              {dept.name || 'Unassigned'}
                            </span>
                            <span className="text-label-md text-on-surface-variant tabular-nums whitespace-nowrap">
                              {formatCurrency(dept.committed)} ({pct}%)
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                            <div
                              className="h-2 rounded-full"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: color,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Row: Overdue Commitments */}
          <div className="bg-surface-container-lowest rounded-card p-space-lg shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm mb-space-md">
              <div className="flex items-center gap-space-sm">
                <span className="w-8 h-8 rounded-xl bg-error-container text-on-error-container flex items-center justify-center">
                  <Icon name="notifications_active" className="text-lg" />
                </span>
                <div>
                  <h2 className="text-headline-sm text-on-surface">
                    Overdue Commitments
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    {overdue?.summary.requisitions ?? 0} overdue ordered
                    requisition(s)
                  </p>
                </div>
              </div>
              <Link
                href="/alerts"
                className="text-label-lg text-primary hover:text-primary-container transition-colors inline-flex items-center gap-space-xs"
              >
                View all alerts
                <Icon name="arrow_forward" className="text-base" />
              </Link>
            </div>

            {!overdue || overdue.items.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant py-space-md">
                No overdue commitments detected right now.
              </p>
            ) : (
              <div className="flex flex-col gap-space-sm">
                {overdue.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-md p-space-md rounded-xl bg-surface-container-low hover:bg-surface-container transition-colors"
                  >
                    <div className="flex items-start sm:items-center gap-space-md min-w-0">
                      <PriorityBadge priority={item.priority} />
                      <div className="min-w-0">
                        <p className="text-title-md text-on-surface truncate">
                          {item.requisitionNumber} — {item.title}
                        </p>
                        <p className="text-body-sm text-on-surface-variant truncate">
                          {item.vendorName} • {item.daysOverdue}d overdue •{' '}
                          {formatCurrency(item.outstandingValue)} outstanding
                        </p>
                      </div>
                    </div>
                    <Link
                      href={`/requisitions/${encodeURIComponent(item.id)}`}
                      className="inline-flex items-center gap-space-xs px-space-md py-space-xs rounded-xl bg-surface-container-lowest text-primary text-label-lg shadow-sm hover:bg-primary hover:text-on-primary transition-colors shrink-0 self-start sm:self-center"
                    >
                      View
                      <Icon name="chevron_right" className="text-base" />
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function AnalyticsDashboardPage() {
  return (
    <RouteGuard allowedRoles={['APPROVER']}>
      <AnalyticsDashboardContent />
    </RouteGuard>
  );
}