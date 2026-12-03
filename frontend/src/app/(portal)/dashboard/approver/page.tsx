'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RouteGuard } from '@/src/components/layout';
import { useAuth } from '@/src/context/AuthContext';
import {
  dashboardService,
  getErrorMessage,
  requisitionsService,
} from '@/src/services/api';
import type { ApproverDashboard, Requisition } from '@/src/types';
import {
  ActionReasonModal,
  Button,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  PriorityBadge,
  useToast,
} from '@/src/components/ui';
import { formatCurrency, formatInteger } from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';

function ApproverDashboardContent() {
  const router = useRouter();
  const { user, canApproveAmount } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState<ApproverDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Requisition | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await dashboardService.approver();
      setData(res.data);
      setSelectedIds([]);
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

  const effectiveLimit = data?.approvalLimit ?? user?.approvalLimit;

  const isWithinLimit = useCallback(
    (amount: number) => {
      if (effectiveLimit !== undefined && effectiveLimit !== null) {
        return amount <= effectiveLimit;
      }
      return canApproveAmount(amount);
    },
    [effectiveLimit, canApproveAmount]
  );

  const queue = useMemo(() => data?.queue.oldestAssigned ?? [], [data]);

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
        message: `${req.requisitionNumber} approved.`,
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
      const res = await requisitionsService.bulkApprove(selectedIds);
      showToast({
        message: `Approved ${res.data.succeeded} requisition(s).`,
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
        message: `${rejectTarget.requisitionNumber} rejected.`,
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
            {effectiveLimit != null && (
              <span className="text-label-sm text-on-surface-variant tabular-nums">
                • Your Limit: {formatCurrency(effectiveLimit)}
              </span>
            )}
          </div>
          <h1 className="text-headline-lg text-on-surface">
            Approver Dashboard
          </h1>
        </div>
        <Button
          variant="surface"
          icon="refresh"
          onClick={() => void loadDashboard()}
        >
          Refresh
        </Button>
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
          endpoint="GET /dashboard/approver"
          onRetry={() => void loadDashboard()}
        />
      ) : !data ? (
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
              label="Assigned To Me"
              value={formatInteger(data.queue.assignedToMe.count)}
              icon="pending_actions"
              iconTone="primary"
              subtext={formatCurrency(data.queue.assignedToMe.amount)}
            />
            <KpiCard
              label="Approved (30 Days)"
              value={formatInteger(data.decisions.last30Days.approved)}
              icon="check_circle"
              iconFilled
              iconTone="secondary"
              subtext={`${formatInteger(data.decisions.allTime.approved)} all-time`}
            />
            <KpiCard
              label="Awaiting Order"
              value={formatInteger(data.pipeline.awaitingOrder.count)}
              icon="shopping_cart"
              iconTone="neutral"
              subtext={formatCurrency(data.pipeline.awaitingOrder.amount)}
            />
            <KpiCard
              label="Overdue Commitments"
              value={formatInteger(data.commitments.overdue.requisitions)}
              valueClassName="text-error"
              icon="priority_high"
              iconFilled
              iconTone="error"
              subtext={formatCurrency(
                data.commitments.overdue.outstandingValue
              )}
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

          {/* Main Grid: Queue Table (8 cols) + Recent Decisions (4 cols) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter items-start">
            <section className="xl:col-span-8 bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
              <div className="p-space-lg flex flex-wrap items-center justify-between gap-space-md">
                <div className="flex items-center gap-space-sm">
                  <h2 className="text-headline-sm text-on-surface">
                    Oldest Assigned Queue
                  </h2>
                  <span className="text-label-md bg-surface-container text-on-surface-variant px-space-sm py-space-xs rounded-full tabular-nums">
                    {queue.length} shown
                  </span>
                </div>
                <Link
                  href="/requisitions?status=SUBMITTED"
                  className="text-label-md text-primary hover:underline"
                >
                  View all submitted
                </Link>
              </div>

              {queue.length === 0 ? (
                <EmptyState
                  icon="task_alt"
                  title="Approval queue is clear"
                  description="There are no pending requisitions assigned to you."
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
                          Requester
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
                            </td>
                            <td className="py-space-md px-space-md whitespace-nowrap">
                              <div className="text-body-md text-on-surface">
                                {req.requester.name}
                              </div>
                              <div className="text-body-sm text-on-surface-variant">
                                {req.department || '—'}
                              </div>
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
                                req.submittedAt ?? req.createdAt
                              )}
                            </td>
                            <td className="py-space-md px-space-md text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-space-xs">
                                <button
                                  type="button"
                                  disabled={busy || !withinLimit}
                                  onClick={() => void handleApprove(req)}
                                  className="px-space-sm py-space-xs rounded-lg bg-primary text-on-primary text-label-md hover:bg-primary-container transition-colors cursor-pointer disabled:opacity-40"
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
                                  className="px-space-sm py-space-xs rounded-lg bg-surface-container text-on-surface-variant text-label-md hover:bg-surface-container-high cursor-pointer"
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

            {/* Right 4 cols: Recent Decisions */}
            <aside className="xl:col-span-4 bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-md">
              <h2 className="text-headline-sm text-on-surface">
                Recent Decisions
              </h2>
              {data.decisions.recent.length === 0 ? (
                <p className="text-body-sm text-on-surface-variant">
                  No recent approval or rejection decisions yet.
                </p>
              ) : (
                <div className="flex flex-col gap-space-sm">
                  {data.decisions.recent.map((dec) => (
                    <Link
                      key={dec.id}
                      href={`/requisitions/${encodeURIComponent(
                        dec.requisition.id
                      )}`}
                      className="p-space-md rounded-xl bg-surface-container-low hover:bg-surface-container transition-colors flex items-center justify-between gap-space-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-space-xs">
                          <span
                            className={`text-label-sm font-semibold ${
                              dec.eventType === 'APPROVED'
                                ? 'text-primary'
                                : 'text-error'
                            }`}
                          >
                            {dec.eventType}
                          </span>
                          <span className="text-label-sm text-on-surface-variant">
                            • {dec.requisition.requisitionNumber}
                          </span>
                        </div>
                        <p className="text-title-md text-on-surface truncate">
                          {dec.requisition.title}
                        </p>
                      </div>
                      <span className="text-title-md text-on-surface tabular-nums shrink-0">
                        {formatCurrency(dec.requisition.totalAmount)}
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </aside>
          </div>
        </>
      )}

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