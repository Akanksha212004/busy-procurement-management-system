'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from 'recharts';
import { useRouter } from 'next/navigation';
import { RouteGuard } from '@/src/components/layout';
import { useAuth } from '@/src/context/AuthContext';
import {
  approvalPolicySchema,
  type ApprovalPolicyFormValues,
} from '@/src/schemas';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type {
  ApprovalPolicy,
  ApprovalStatistics,
  ApproverDashboardSummary,
  Requisition,
} from '@/src/types';
import {
  ActionReasonModal,
  Button,
  EmptyState,
  ErrorState,
  FormField,
  Icon,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  Modal,
  PriorityBadge,
  TextInput,
  useToast,
} from '@/src/components/ui';
import { formatCurrency, formatInteger } from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';

type QueueFilter = 'all' | 'urgent' | 'high';

function ApproverDashboardContent() {
  const router = useRouter();
  const { user, canApproveAmount } = useAuth();
  const { showToast } = useToast();

  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [summary, setSummary] = useState<ApproverDashboardSummary | null>(null);
  const [queue, setQueue] = useState<Requisition[]>([]);
  const [stats, setStats] = useState<ApprovalStatistics | null>(null);
  const [policy, setPolicy] = useState<ApprovalPolicy | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Requisition | null>(null);

  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const policyForm = useForm<ApprovalPolicyFormValues>({
    resolver: zodResolver(approvalPolicySchema),
    defaultValues: {
      tierName: '',
      autoApproveThreshold: 0,
      standardApproverLimit: 10000,
      executiveEscalationThreshold: 25000,
      slaTargetHours: 8,
    },
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, queueRes, statsRes] = await Promise.all([
        requisitionsService.getApproverSummary(),
        requisitionsService.getApproverQueue(queueFilter),
        requisitionsService.getApprovalStatistics(),
      ]);
      setSummary(summaryRes.data);
      setQueue(queueRes.data);
      setStats(statsRes.data);
      setSelectedIds([]);
    } catch (err) {
      setSummary(null);
      setQueue([]);
      setStats(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [queueFilter]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const openPolicyModal = async () => {
    setPolicyError(null);
    setPolicyModalOpen(true);
    try {
      const res = await requisitionsService.getApprovalPolicy();
      setPolicy(res.data);
      policyForm.reset({
        tierName: res.data.tierName,
        autoApproveThreshold: res.data.autoApproveThreshold,
        standardApproverLimit: res.data.standardApproverLimit,
        executiveEscalationThreshold: res.data.executiveEscalationThreshold,
        slaTargetHours: res.data.slaTargetHours,
      });
    } catch (err) {
      setPolicyError(getErrorMessage(err));
    }
  };

  const onSavePolicy = policyForm.handleSubmit(async (values) => {
    setPolicyError(null);
    try {
      const res = await requisitionsService.updateApprovalPolicy(values);
      setPolicy(res.data);
      setPolicyModalOpen(false);
      showToast({
        message: 'Approval policy settings updated.',
        tone: 'success',
      });
      await loadDashboard();
    } catch (err) {
      setPolicyError(getErrorMessage(err));
    }
  });

  const effectiveLimit = summary?.approvalLimit ?? user?.approvalLimit;

  const isWithinLimit = useCallback(
    (amount: number) => {
      if (effectiveLimit !== undefined && effectiveLimit !== null) {
        return amount <= effectiveLimit;
      }
      return canApproveAmount(amount);
    },
    [effectiveLimit, canApproveAmount]
  );

  const eligibleQueue = useMemo(
    () => queue.filter((req) => isWithinLimit(req.totalAmount)),
    [queue, isWithinLimit]
  );

  const allSelected =
    eligibleQueue.length > 0 &&
    eligibleQueue.every((req) => selectedIds.includes(req.id));

  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : eligibleQueue.map((r) => r.id));
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleApprove = async (req: Requisition) => {
    if (!isWithinLimit(req.totalAmount)) {
      showToast({
        message: `${req.requisitionNumber} (${formatCurrency(req.totalAmount)}) exceeds your approval limit.`,
        tone: 'warning',
      });
      return;
    }
    setRowBusyId(req.id);
    try {
      await requisitionsService.approve(req.id);
      showToast({
        message: `${req.requisitionNumber} approved and routed to PO.`,
        tone: 'success',
      });
      await loadDashboard();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setRowBusyId(null);
    }
  };

  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await requisitionsService.batchApprove({
        requisitionIds: selectedIds,
      });
      showToast({
        message: `Approved ${res.data.approvedIds.length} requisition(s).`,
        tone: 'success',
      });
      setSelectedIds([]);
      await loadDashboard();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleConfirmReject = async (reason: string) => {
    if (!rejectTarget) return;
    setRowBusyId(rejectTarget.id);
    try {
      await requisitionsService.reject(rejectTarget.id, reason);
      showToast({
        message: `${rejectTarget.requisitionNumber} rejected and returned to requester.`,
        tone: 'info',
      });
      setRejectTarget(null);
      await loadDashboard();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setRowBusyId(null);
    }
  };

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <div className="flex flex-wrap items-center gap-space-sm">
            <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-full">
              Approver Workspace
            </span>
            {summary?.fiscalPeriod && (
              <span className="text-body-sm text-on-surface-variant">
                {summary.fiscalPeriod}
              </span>
            )}
            {effectiveLimit !== undefined && (
              <span className="text-label-sm text-on-surface-variant tabular-nums">
                • Your Limit: {formatCurrency(effectiveLimit)}
              </span>
            )}
          </div>
          <h1 className="text-headline-lg text-on-surface">
            Approver Dashboard
          </h1>
        </div>
        <div className="flex items-center gap-space-sm">
          <Button
            variant="surface"
            icon="tune"
            onClick={() => void openPolicyModal()}
          >
            Approval Policy Settings
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="flex flex-col gap-space-lg">
          <LoadingKpiGridSkeleton count={4} />
          <div className="bg-surface-container-lowest rounded-xl shadow-sm">
            <LoadingTableSkeleton rows={6} />
          </div>
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Approver Dashboard"
          message={error}
          endpoint="GET /dashboard/approver/summary"
          onRetry={() => void loadDashboard()}
        />
      ) : !summary ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="fact_check"
            title="No approval dashboard data"
            description="No pending requisitions or approval metrics were returned by the backend."
          />
        </div>
      ) : (
        <>
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter">
            <KpiCard
              label="Pending My Approval"
              value={formatInteger(summary.pendingMyApprovalCount)}
              icon="pending_actions"
              iconTone="primary"
              badge={
                <span className="text-label-md text-primary bg-primary-fixed/60 px-space-sm py-space-xs rounded-full tabular-nums">
                  {formatCurrency(summary.pendingTotalValue)} total
                </span>
              }
            />
            <KpiCard
              label="Approved This Week"
              value={formatInteger(summary.approvedThisWeekCount)}
              icon="check_circle"
              iconFilled
              iconTone="secondary"
              badge={
                <span className="text-label-md text-on-secondary-container flex items-center gap-space-xs">
                  <Icon name="trending_up" className="text-base" />
                  {summary.approvedDelta}
                </span>
              }
            />
            <KpiCard
              label="Avg. Approval Time"
              value={summary.avgApprovalHours}
              icon="schedule"
              iconTone="neutral"
              subtext={`SLA target: ${summary.slaTargetHours}`}
            />
            <KpiCard
              label="Overdue / Urgent"
              value={formatInteger(summary.overdueUrgentCount)}
              valueClassName="text-error"
              icon="priority_high"
              iconFilled
              iconTone="error"
              badge={
                <span className="text-label-md text-on-error-container bg-error-container px-space-sm py-space-xs rounded-full">
                  Action required
                </span>
              }
            />
          </div>

          {/* Bulk Approval Action Bar */}
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-space-sm bg-inverse-surface text-inverse-on-surface px-space-md py-space-sm rounded-xl shadow-md">
              <span className="text-title-md tabular-nums">
                {selectedIds.length} queued requisition(s) selected for bulk
                approval
              </span>
              <div className="flex items-center gap-space-sm">
                <Button
                  size="sm"
                  variant="primary-container"
                  icon="done_all"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkApprove()}
                >
                  {bulkBusy ? 'Approving...' : 'Bulk Approve'}
                </Button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-space-md py-1.5 rounded-lg bg-white/15 text-inverse-on-surface text-label-md hover:bg-white/25 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Main Grid: Queue Table (8 cols) + Approval Statistics (4 cols) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter items-start">
            <section className="xl:col-span-8 bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
              <div className="p-space-lg bg-surface-container-lowest flex flex-wrap items-center justify-between gap-space-md">
                <div className="flex items-center gap-space-sm">
                  <h2 className="text-headline-sm text-on-surface">
                    Pending Approval Queue
                  </h2>
                  <span className="text-label-md bg-surface-container text-on-surface-variant px-space-sm py-space-xs rounded-full tabular-nums">
                    {queue.length} shown
                  </span>
                </div>
                <div
                  className="flex items-center gap-space-xs bg-surface-container-low p-space-xs rounded-xl"
                  role="tablist"
                  aria-label="Filter approval queue"
                >
                  {(
                    [
                      { value: 'all', label: 'All' },
                      { value: 'urgent', label: 'Urgent' },
                      { value: 'high', label: 'High Value' },
                    ] as const
                  ).map((tab) => {
                    const active = queueFilter === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setQueueFilter(tab.value)}
                        className={`px-space-sm py-space-xs rounded-lg text-label-md transition-all cursor-pointer whitespace-nowrap ${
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

              {queue.length === 0 ? (
                <EmptyState
                  icon="task_alt"
                  title="Approval queue is clear"
                  description="There are no pending requisitions matching this priority filter."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-surface-container-low">
                        <th className="py-space-sm pl-space-md pr-2 w-10">
                          <input
                            type="checkbox"
                            aria-label="Select all approvable requisitions"
                            checked={allSelected}
                            disabled={eligibleQueue.length === 0}
                            onChange={toggleAll}
                            className="w-4 h-4 rounded accent-primary-container cursor-pointer disabled:opacity-40"
                          />
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                          Priority
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                          Req ID
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant">
                          Title
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                          Requester &amp; Dept
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                          Vendor
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant text-right whitespace-nowrap">
                          Amount
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                          Submitted
                        </th>
                        <th className="py-space-sm px-space-md text-label-sm uppercase text-on-surface-variant text-right whitespace-nowrap">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {queue.map((req, idx) => {
                        const withinLimit = isWithinLimit(req.totalAmount);
                        const busy = rowBusyId === req.id;

                        return (
                          <tr
                            key={req.id}
                            className={`hover:bg-surface-container-low/60 transition-colors ${
                              idx % 2 === 1 ? 'bg-surface-container-low/30' : ''
                            }`}
                          >
                            <td className="py-space-md pl-space-md pr-2">
                              <input
                                type="checkbox"
                                aria-label={`Select ${req.requisitionNumber}`}
                                disabled={!withinLimit}
                                checked={selectedIds.includes(req.id)}
                                onChange={() => toggleRow(req.id)}
                                className="w-4 h-4 rounded accent-primary-container cursor-pointer disabled:opacity-30"
                              />
                            </td>
                            <td className="py-space-md px-space-md whitespace-nowrap">
                              <PriorityBadge priority={req.priority} />
                            </td>
                            <td className="py-space-md px-space-md text-label-lg text-primary whitespace-nowrap">
                              {req.requisitionNumber}
                            </td>
                            <td className="py-space-md px-space-md min-w-[180px]">
                              <div className="text-title-md text-on-surface truncate max-w-[210px]">
                                {req.title}
                              </div>
                              {req.subtitle && (
                                <div className="text-body-sm text-on-surface-variant truncate max-w-[210px]">
                                  {req.subtitle}
                                </div>
                              )}
                            </td>
                            <td className="py-space-md px-space-md whitespace-nowrap">
                              <div className="text-body-md text-on-surface">
                                {req.requesterName}
                              </div>
                              <div className="text-body-sm text-on-surface-variant">
                                {req.department}
                              </div>
                            </td>
                            <td className="py-space-md px-space-md text-body-md text-on-surface whitespace-nowrap">
                              {req.vendorName}
                            </td>
                            <td className="py-space-md px-space-md text-right whitespace-nowrap">
                              <div className="text-title-md text-on-surface tabular-nums">
                                {formatCurrency(req.totalAmount)}
                              </div>
                              {!withinLimit && (
                                <span className="text-label-sm text-error">
                                  Exceeds limit
                                </span>
                              )}
                            </td>
                            <td className="py-space-md px-space-md text-body-sm text-on-surface-variant whitespace-nowrap">
                              {formatDisplayDate(
                                req.submittedDate ?? req.createdAt
                              )}
                            </td>
                            <td className="py-space-md px-space-md text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-space-xs">
                                <button
                                  type="button"
                                  disabled={busy || !withinLimit}
                                  title={
                                    withinLimit
                                      ? 'Approve Requisition'
                                      : 'Exceeds your approval limit'
                                  }
                                  onClick={() => void handleApprove(req)}
                                  className="px-space-sm py-space-xs rounded-lg bg-primary text-on-primary text-label-md hover:bg-primary-container transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => setRejectTarget(req)}
                                  className="px-space-sm py-space-xs rounded-lg bg-error-container/60 text-on-error-container text-label-md hover:bg-error-container transition-colors cursor-pointer disabled:opacity-40"
                                >
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    router.push(
                                      `/requisitions/${encodeURIComponent(req.id)}`
                                    )
                                  }
                                  className="px-space-sm py-space-xs rounded-lg bg-surface-container text-on-surface-variant text-label-md hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer"
                                >
                                  Review
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Right 4 cols: Approval Statistics Card with Recharts */}
            <aside className="xl:col-span-4 bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-lg">
              {stats ? (
                <>
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-headline-sm text-on-surface">
                        Approval Statistics
                      </h2>
                      <p className="text-body-sm text-on-surface-variant">
                        Monthly volume &amp; budget utilization
                      </p>
                    </div>
                    <span className="text-label-sm uppercase text-primary bg-primary-fixed px-space-sm py-space-xs rounded-full whitespace-nowrap">
                      {stats.periodLabel}
                    </span>
                  </div>

                  {/* Monthly Approval Volume Bar Chart (Recharts) */}
                  <div className="bg-surface-container-low rounded-xl p-space-md flex flex-col gap-space-sm">
                    <div className="flex items-baseline justify-between">
                      <span className="text-label-md text-on-surface-variant">
                        Monthly Approval Volume
                      </span>
                      <span className="text-title-lg text-on-surface tabular-nums">
                        {formatInteger(stats.monthlyPoVolume)} POs
                      </span>
                    </div>
                    <div className="w-full h-32">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={stats.monthlySeries}
                          margin={{ top: 8, right: 4, left: 4, bottom: 0 }}
                        >
                          <XAxis
                            dataKey="month"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: '#434655', fontSize: 11 }}
                          />
                          <Tooltip
                            cursor={{ fill: 'rgba(0, 74, 198, 0.06)' }}
                            contentStyle={{
                              backgroundColor: '#ffffff',
                              border: '1px solid #e0e3e5',
                              borderRadius: '0.5rem',
                              fontSize: '12px',
                            }}
                          />
                          <Bar dataKey="volume" radius={[4, 4, 0, 0]}>
                            {stats.monthlySeries.map((entry, idx) => (
                              <Cell
                                key={entry.month}
                                fill="#004ac6"
                                fillOpacity={
                                  entry.isCurrent
                                    ? 1
                                    : Math.min(0.85, 0.3 + idx * 0.12)
                                }
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Budget Utilization Progress */}
                  <div className="flex flex-col gap-space-md">
                    <div className="flex items-center justify-between">
                      <span className="text-label-lg text-on-surface">
                        Budget Utilization
                      </span>
                      <span className="text-title-md text-primary tabular-nums">
                        {stats.budgetUtilizationPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="w-full h-3 bg-surface-container rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, Math.max(0, stats.budgetUtilizationPct))}%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-body-sm text-on-surface-variant tabular-nums">
                      <span>
                        {formatCurrency(stats.committedAmount)} committed
                      </span>
                      <span>{formatCurrency(stats.budgetCapAmount)} cap</span>
                    </div>
                  </div>

                  {/* Top Spend Categories */}
                  <div className="flex flex-col gap-space-sm pt-space-xs">
                    <span className="text-label-sm uppercase text-on-surface-variant">
                      Top Spend Categories
                    </span>
                    <div className="flex flex-col gap-space-sm">
                      {stats.topCategories.map((cat) => (
                        <div
                          key={cat.name}
                          className="flex items-center justify-between bg-surface-container-low px-space-md py-space-sm rounded-xl"
                        >
                          <span className="text-body-md text-on-surface">
                            {cat.name}
                          </span>
                          <span className="text-title-md text-on-surface tabular-nums">
                            {formatCurrency(cat.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <EmptyState
                  icon="bar_chart"
                  title="Statistics unavailable"
                  description="No approval statistics returned for the active period."
                />
              )}
            </aside>
          </div>
        </>
      )}

      {/* Rejection Reason Modal */}
      <ActionReasonModal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject ${rejectTarget?.requisitionNumber ?? ''}`}
        subtitle="A rejection reason is required and will be shared with the requester."
        label="Rejection Reason"
        placeholder="Explain why this requisition cannot be approved..."
        confirmLabel="Reject Requisition"
        confirmVariant="danger"
        submitting={Boolean(rowBusyId)}
        onConfirm={(reason) => void handleConfirmReject(reason)}
      />

      {/* Approval Policy Settings Modal */}
      <Modal
        open={policyModalOpen}
        onClose={() => setPolicyModalOpen(false)}
        title="Approval Policy Settings"
        subtitle={
          policy
            ? `Active Tier: ${policy.tierName}`
            : 'Configure approval thresholds and SLA targets via backend API.'
        }
        footer={
          <>
            <Button
              variant="subtle"
              onClick={() => setPolicyModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary-container"
              disabled={policyForm.formState.isSubmitting}
              onClick={() => void onSavePolicy()}
            >
              {policyForm.formState.isSubmitting
                ? 'Saving...'
                : 'Save Policy'}
            </Button>
          </>
        }
      >
        <form onSubmit={onSavePolicy} className="flex flex-col gap-space-md">
          {policyError && (
            <div
              role="alert"
              className="p-space-sm rounded-xl bg-error-container text-on-error-container text-body-sm"
            >
              {policyError}
            </div>
          )}
          <FormField
            label="Approval Tier Name"
            htmlFor="policy-tier"
            required
            error={policyForm.formState.errors.tierName?.message}
          >
            <TextInput
              id="policy-tier"
              placeholder="e.g., Tier 2 Department Approval"
              hasError={Boolean(policyForm.formState.errors.tierName)}
              {...policyForm.register('tierName')}
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
            <FormField
              label="Auto-Approve Threshold ($)"
              htmlFor="policy-auto"
              required
              error={policyForm.formState.errors.autoApproveThreshold?.message}
            >
              <TextInput
                id="policy-auto"
                type="number"
                min={0}
                hasError={Boolean(
                  policyForm.formState.errors.autoApproveThreshold
                )}
                {...policyForm.register('autoApproveThreshold', {
                  valueAsNumber: true,
                })}
              />
            </FormField>

            <FormField
              label="Standard Approver Limit ($)"
              htmlFor="policy-limit"
              required
              error={policyForm.formState.errors.standardApproverLimit?.message}
            >
              <TextInput
                id="policy-limit"
                type="number"
                min={1}
                hasError={Boolean(
                  policyForm.formState.errors.standardApproverLimit
                )}
                {...policyForm.register('standardApproverLimit', {
                  valueAsNumber: true,
                })}
              />
            </FormField>

            <FormField
              label="Executive Escalation ($)"
              htmlFor="policy-exec"
              required
              error={
                policyForm.formState.errors.executiveEscalationThreshold
                  ?.message
              }
            >
              <TextInput
                id="policy-exec"
                type="number"
                min={1}
                hasError={Boolean(
                  policyForm.formState.errors.executiveEscalationThreshold
                )}
                {...policyForm.register('executiveEscalationThreshold', {
                  valueAsNumber: true,
                })}
              />
            </FormField>

            <FormField
              label="SLA Target (Hours)"
              htmlFor="policy-sla"
              required
              error={policyForm.formState.errors.slaTargetHours?.message}
            >
              <TextInput
                id="policy-sla"
                type="number"
                min={1}
                hasError={Boolean(policyForm.formState.errors.slaTargetHours)}
                {...policyForm.register('slaTargetHours', {
                  valueAsNumber: true,
                })}
              />
            </FormField>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function ApproverDashboardPage() {
  return (
    <RouteGuard allowedRoles={['APPROVER']}>
      <ApproverDashboardContent />
    </RouteGuard>
  );
}
