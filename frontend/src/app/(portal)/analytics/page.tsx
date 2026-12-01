'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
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
import {
  ANALYTICS_DATE_RANGE_LABELS,
  type AnalyticsDashboardData,
  type AnalyticsDateRange,
} from '@/src/types';
import {
  AlertSeverityBadge,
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
import { formatDateTime } from '@/src/lib/dates';
import { triggerFileDownload } from '@/src/lib/csv';

const DATE_RANGES: AnalyticsDateRange[] = [
  'LAST_30_DAYS',
  'LAST_90_DAYS',
  'YEAR_TO_DATE',
  'LAST_12_MONTHS',
];

function AnalyticsDashboardContent() {
  const { showToast } = useToast();

  const [dateRange, setDateRange] = useState<AnalyticsDateRange>('LAST_90_DAYS');
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [data, setData] = useState<AnalyticsDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setRangeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await analyticsService.getOverview(dateRange);
      setData(response.data);
    } catch (err) {
      setData(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [dateRange]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleDownloadReport = async () => {
    setDownloading(true);
    try {
      const blob = await analyticsService.downloadReport(dateRange);
      triggerFileDownload(
        blob,
        `procurement-analytics-${dateRange.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast({
        message: 'Procurement analytics report downloaded.',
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
            {data?.updatedAt && (
              <span className="text-body-sm text-on-surface-variant">
                Updated {formatDateTime(data.updatedAt)}
              </span>
            )}
          </div>
          <h1 className="text-headline-lg text-on-surface">
            Procurement Analytics
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm">
          {/* Date Range Dropdown */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setRangeMenuOpen((prev) => !prev)}
              aria-expanded={rangeMenuOpen}
              className="flex items-center gap-space-sm bg-surface-container-lowest text-on-surface px-space-md py-space-sm rounded-xl shadow-sm hover:bg-surface-container-low transition-colors cursor-pointer"
            >
              <Icon
                name="calendar_today"
                className="text-on-surface-variant text-lg"
              />
              <span className="text-label-lg whitespace-nowrap">
                {ANALYTICS_DATE_RANGE_LABELS[dateRange]}
              </span>
              <Icon
                name="expand_more"
                className="text-on-surface-variant text-lg"
              />
            </button>
            {rangeMenuOpen && (
              <div className="absolute right-0 mt-space-xs w-48 bg-surface-container-lowest rounded-xl shadow-lg z-30 py-space-xs">
                {DATE_RANGES.map((range) => {
                  const active = dateRange === range;
                  return (
                    <button
                      key={range}
                      type="button"
                      onClick={() => {
                        setDateRange(range);
                        setRangeMenuOpen(false);
                      }}
                      className={`w-full text-left px-space-md py-space-sm text-body-sm transition-colors cursor-pointer ${
                        active
                          ? 'text-primary font-semibold bg-primary-fixed/40'
                          : 'text-on-surface hover:bg-surface-container-low'
                      }`}
                    >
                      {ANALYTICS_DATE_RANGE_LABELS[range]}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <Button
            variant="primary"
            icon="download"
            disabled={downloading}
            onClick={() => void handleDownloadReport()}
          >
            {downloading ? 'Exporting...' : 'Download Report'}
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
          endpoint={`GET /analytics/overview?range=${dateRange}`}
          onRetry={() => void loadAnalytics()}
        />
      ) : !data ? (
        <div className="bg-surface-container-lowest rounded-card shadow-sm">
          <EmptyState
            icon="bar_chart"
            title="No analytics data available"
            description="Once purchase requisitions and purchase orders are processed, spend trends and cycle-time metrics will appear here."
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
              label="Total Spend"
              value={formatCurrency(data.kpis.totalSpend)}
              icon="payments"
              iconTone="primary"
              badge={
                <span className="inline-flex items-center gap-space-xs px-space-sm py-space-xs rounded-full bg-primary-fixed text-primary text-label-sm">
                  <Icon name="trending_up" className="text-sm" />
                  {data.kpis.totalSpendDelta}
                </span>
              }
              subtext={data.kpis.priorSpendComparison}
            />
            <KpiCard
              variant="analytics"
              radius="card"
              decorativeGlowTone="secondary"
              label="Avg. Cycle Time"
              value={`${data.kpis.avgCycleTimeDays.toFixed(1)} Days`}
              icon="schedule"
              iconTone="secondary"
              badge={
                <span className="inline-flex items-center gap-space-xs px-space-sm py-space-xs rounded-full bg-primary-fixed text-primary text-label-sm">
                  <Icon name="trending_down" className="text-sm" />
                  {data.kpis.cycleTimeDelta}
                </span>
              }
              subtext={`Target SLA: ${data.kpis.targetSlaDays.toFixed(1)} Days`}
            />
            <KpiCard
              variant="analytics"
              radius="card"
              decorativeGlowTone="primary"
              label="On-Time Delivery"
              value={`${data.kpis.onTimeDeliveryPct.toFixed(1)}%`}
              icon="local_shipping"
              iconTone="primary"
              badge={
                <span className="inline-flex items-center gap-space-xs px-space-sm py-space-xs rounded-full bg-primary-fixed text-primary text-label-sm">
                  <Icon name="check_circle" className="text-sm" />
                  {data.kpis.onTimeDeliveryDelta}
                </span>
              }
              subtext={data.kpis.onScheduleSummary}
            />
            <KpiCard
              variant="analytics"
              radius="card"
              decorativeGlowTone="error"
              label="Overdue Approvals"
              value={formatInteger(data.kpis.overdueApprovalsCount)}
              icon="warning"
              iconTone="error"
              badge={
                <span className="inline-flex items-center gap-space-xs px-space-sm py-space-xs rounded-full bg-error-container text-on-error-container text-label-sm">
                  <span className="w-1.5 h-1.5 rounded-full bg-error" />
                  Action Needed
                </span>
              }
              subtext={data.kpis.oldestPendingLabel}
            />
          </div>

          {/* Middle Row: 2 Recharts Chart Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter mb-space-xl">
            {/* Left Chart: Monthly Spend vs. Budget (7 cols) */}
            <div className="lg:col-span-7 bg-surface-container-lowest rounded-card p-space-lg shadow-sm flex flex-col justify-between">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm mb-space-lg">
                <div>
                  <h2 className="text-headline-sm text-on-surface">
                    Monthly Spend vs. Budget
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    Actual expenditure compared against allocated monthly cap
                  </p>
                </div>
                <div className="flex items-center gap-space-md">
                  <div className="flex items-center gap-space-xs">
                    <span className="w-2.5 h-2.5 rounded-full bg-primary" />
                    <span className="text-label-md text-on-surface-variant">
                      Actual Spend
                    </span>
                  </div>
                  <div className="flex items-center gap-space-xs">
                    <span className="w-2.5 h-2.5 rounded-full bg-outline" />
                    <span className="text-label-md text-on-surface-variant">
                      Budget
                    </span>
                  </div>
                </div>
              </div>

              <div className="w-full h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={data.monthlySpend}
                    margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="#e0e3e5"
                      strokeDasharray="4 4"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="month"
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
                      dataKey="actualSpend"
                      name="Actual Spend"
                      fill="#004ac6"
                      radius={[6, 6, 0, 0]}
                      barSize={32}
                    />
                    <Line
                      type="monotone"
                      dataKey="budgetCap"
                      name="Budget Cap"
                      stroke="#737686"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: '#ffffff', stroke: '#737686', strokeWidth: 2 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Right Chart: Spend by Category (5 cols) */}
            <div className="lg:col-span-5 bg-surface-container-lowest rounded-card p-space-lg shadow-sm flex flex-col justify-between">
              <div className="mb-space-md">
                <h2 className="text-headline-sm text-on-surface">
                  Spend by Category
                </h2>
                <p className="text-body-sm text-on-surface-variant">
                  Distribution across core procurement categories
                </p>
              </div>

              {data.categorySpend.length === 0 ? (
                <EmptyState
                  icon="pie_chart"
                  title="No category spend data"
                  description="Category spend breakdown will appear once spend is recorded."
                />
              ) : (
                <div className="flex flex-col sm:flex-row items-center gap-space-lg my-auto">
                  {/* Donut Chart (Recharts) */}
                  <div className="relative w-44 h-44 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.categorySpend}
                          dataKey="amount"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={72}
                          paddingAngle={3}
                          stroke="none"
                        >
                          {data.categorySpend.map((entry) => (
                            <Cell key={entry.name} fill={entry.colorHex} />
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
                        {formatCompactCurrency(data.kpis.totalSpend)}
                      </span>
                    </div>
                  </div>

                  {/* Category Breakdown Bars */}
                  <div className="flex-1 w-full flex flex-col gap-space-md">
                    {data.categorySpend.map((cat) => (
                      <div key={cat.name}>
                        <div className="flex items-center justify-between gap-space-xs mb-space-xs">
                          <span className="text-label-lg text-on-surface truncate">
                            {cat.name}
                          </span>
                          <span className="text-label-md text-on-surface-variant tabular-nums whitespace-nowrap">
                            {formatCurrency(cat.amount)} ({cat.percentage}%)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
                          <div
                            className="h-2 rounded-full"
                            style={{
                              width: `${Math.min(100, Math.max(0, cat.percentage))}%`,
                              backgroundColor: cat.colorHex,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Row: Overdue & Bottleneck Alerts */}
          <div className="bg-surface-container-lowest rounded-card p-space-lg shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm mb-space-md">
              <div className="flex items-center gap-space-sm">
                <span className="w-8 h-8 rounded-xl bg-error-container text-on-error-container flex items-center justify-center">
                  <Icon name="notifications_active" className="text-lg" />
                </span>
                <div>
                  <h2 className="text-headline-sm text-on-surface">
                    Overdue &amp; Bottleneck Alerts
                  </h2>
                  <p className="text-body-sm text-on-surface-variant">
                    {data.alerts.length} urgent item(s) requiring immediate
                    procurement intervention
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

            {data.alerts.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant py-space-md">
                No overdue approvals or delivery bottlenecks detected for this
                period.
              </p>
            ) : (
              <div className="flex flex-col gap-space-sm">
                {data.alerts.map((alert) => {
                  const targetHref =
                    alert.referenceType === 'PURCHASE_ORDER'
                      ? `/receiving?po=${encodeURIComponent(alert.referenceId)}`
                      : `/requisitions/${encodeURIComponent(alert.referenceId)}`;
                  return (
                    <div
                      key={alert.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-md p-space-md rounded-xl bg-surface-container-low hover:bg-surface-container transition-colors"
                    >
                      <div className="flex items-start sm:items-center gap-space-md min-w-0">
                        <AlertSeverityBadge severity={alert.severity} />
                        <div className="min-w-0">
                          <p className="text-title-md text-on-surface truncate">
                            {alert.title}
                          </p>
                          <p className="text-body-sm text-on-surface-variant truncate">
                            {alert.subtitle}
                          </p>
                        </div>
                      </div>
                      <Link
                        href={targetHref}
                        className="inline-flex items-center gap-space-xs px-space-md py-space-xs rounded-xl bg-surface-container-lowest text-primary text-label-lg shadow-sm hover:bg-primary hover:text-on-primary transition-colors shrink-0 self-start sm:self-center"
                      >
                        View
                        <Icon name="chevron_right" className="text-base" />
                      </Link>
                    </div>
                  );
                })}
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
