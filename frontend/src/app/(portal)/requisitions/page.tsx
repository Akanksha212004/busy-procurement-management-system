'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type {
  Department,
  Requisition,
  RequisitionFilterParams,
  RequisitionListResponse,
  RequisitionStatus,
} from '@/src/types';
import {
  ActionReasonModal,
  Button,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  LoadingKpiGridSkeleton,
  LoadingTableSkeleton,
  StatusBadge,
  UserAvatar,
  useToast,
} from '@/src/components/ui';
import {
  formatCompactCurrency,
  formatCurrency,
  formatInteger,
} from '@/src/lib/format';
import { formatDisplayDate } from '@/src/lib/dates';
import {
  canApproveOrReject,
  canEditRequisition,
  REQUISITION_STATUS_LABELS,
} from '@/src/lib/requisitionStatus';
import { triggerFileDownload } from '@/src/lib/csv';

const ALL_STATUSES: RequisitionStatus[] = [
  'DRAFT',
  'PENDING_APPROVAL',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'ORDERED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
];

const PAGE_SIZE = 10;

function RequisitionsListingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isApprover, isRequester, canApproveAmount } = useAuth();
  const { showToast } = useToast();

  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [debouncedSearch, setDebouncedSearch] = useState(
    searchParams.get('q') ?? ''
  );
  const [statusFilter, setStatusFilter] = useState<RequisitionStatus | 'ALL'>(
    (searchParams.get('status') as RequisitionStatus | 'ALL') || 'ALL'
  );
  const [departmentFilter, setDepartmentFilter] = useState<string>(
    searchParams.get('department') ?? 'ALL'
  );
  const [dateFrom, setDateFrom] = useState(searchParams.get('dateFrom') ?? '');
  const [dateTo, setDateTo] = useState(searchParams.get('dateTo') ?? '');
  const [sortBy, setSortBy] =
    useState<NonNullable<RequisitionFilterParams['sortBy']>>('newest');
  const [page, setPage] = useState(1);

  const [departments, setDepartments] = useState<Department[]>([]);
  const [data, setData] = useState<RequisitionListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<Requisition | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const q = searchParams.get('q') ?? '';
    setSearch(q);
    setDebouncedSearch(q);
  }, [searchParams]);

  useEffect(() => {
    void requisitionsService
      .listDepartments()
      .then((res) => setDepartments(res.data))
      .catch(() => {
        // Handled cleanly by main list request if backend unavailable
      });
  }, []);

  const queryParams = useMemo<RequisitionFilterParams>(
    () => ({
      search: debouncedSearch || undefined,
      status: statusFilter,
      department: departmentFilter,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      sortBy,
      page,
      pageSize: PAGE_SIZE,
    }),
    [
      debouncedSearch,
      statusFilter,
      departmentFilter,
      dateFrom,
      dateTo,
      sortBy,
      page,
    ]
  );

  const loadRequisitions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await requisitionsService.list(queryParams);
      setData(response.data);
      setSelectedIds([]);
    } catch (err) {
      setData(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [queryParams]);

  useEffect(() => {
    void loadRequisitions();
  }, [loadRequisitions]);

  const items = data?.items ?? [];
  const approvableItems = useMemo(
    () =>
      items.filter(
        (req) =>
          isApprover &&
          canApproveOrReject(req.status) &&
          canApproveAmount(req.totalAmount)
      ),
    [items, isApprover, canApproveAmount]
  );

  const allSelectableChecked =
    approvableItems.length > 0 &&
    approvableItems.every((req) => selectedIds.includes(req.id));

  const toggleSelectAll = () => {
    if (allSelectableChecked) {
      setSelectedIds([]);
    } else {
      setSelectedIds(approvableItems.map((req) => req.id));
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) return;
    setBulkApproving(true);
    try {
      const res = await requisitionsService.batchApprove({
        requisitionIds: selectedIds,
      });
      const approvedCount = res.data.approvedIds.length;
      const skippedCount = res.data.skipped.length;
      showToast({
        message:
          skippedCount > 0
            ? `Approved ${approvedCount} requisition(s); ${skippedCount} skipped due to policy/limit rules.`
            : `Approved ${approvedCount} requisition(s).`,
        tone: skippedCount > 0 ? 'warning' : 'success',
      });
      setSelectedIds([]);
      await loadRequisitions();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBulkApproving(false);
    }
  };

  const handleSingleApprove = async (req: Requisition) => {
    if (!canApproveAmount(req.totalAmount)) {
      showToast({
        message: `Total ${formatCurrency(req.totalAmount)} exceeds your approval limit (${formatCurrency(user?.approvalLimit ?? 0)}).`,
        tone: 'warning',
      });
      return;
    }
    setActionBusyId(req.id);
    try {
      await requisitionsService.approve(req.id);
      showToast({
        message: `${req.requisitionNumber} approved.`,
        tone: 'success',
      });
      await loadRequisitions();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleConfirmReject = async (reason: string) => {
    if (!rejectTarget) return;
    setActionBusyId(rejectTarget.id);
    try {
      await requisitionsService.reject(rejectTarget.id, reason);
      showToast({
        message: `${rejectTarget.requisitionNumber} rejected.`,
        tone: 'info',
      });
      setRejectTarget(null);
      await loadRequisitions();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setActionBusyId(null);
    }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = await requisitionsService.exportCsv(queryParams);
      triggerFileDownload(
        blob,
        `requisitions-${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast({ message: 'Requisitions CSV downloaded.', tone: 'success' });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handleResetFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setStatusFilter('ALL');
    setDepartmentFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setSortBy('newest');
    setPage(1);
    router.replace('/requisitions');
  };

  const hasActiveFilters =
    Boolean(debouncedSearch) ||
    statusFilter !== 'ALL' ||
    departmentFilter !== 'ALL' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const summary = data?.summary;
  const totalResults = data?.total ?? 0;
  const totalPages = Math.max(1, data?.totalPages ?? 1);
  const rangeStart = totalResults === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * PAGE_SIZE, totalResults);

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <div className="flex items-center gap-space-sm">
            <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-lg">
              Procurement
            </span>
            {summary?.fiscalPeriod && (
              <span className="text-label-sm text-on-surface-variant">
                {summary.fiscalPeriod}
              </span>
            )}
          </div>
          <h1 className="text-headline-lg text-on-surface">All Requisitions</h1>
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
          {(!user || isRequester) && (
            <Link
              href="/requisitions/new"
              className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary-container text-label-lg shadow-sm hover:bg-primary transition-colors whitespace-nowrap"
            >
              <Icon name="add" className="text-lg" />
              New Requisition
            </Link>
          )}
        </div>
      </div>

      {/* Compact 4-KPI Summary Strip */}
      {loading && !data ? (
        <LoadingKpiGridSkeleton count={4} />
      ) : summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter">
          <KpiCard
            variant="compact"
            label="Total Requisitions"
            value={formatInteger(summary.totalRequisitions)}
            subtext={summary.totalRequisitionsDelta}
            icon="receipt_long"
            iconTone="primary"
          />
          <KpiCard
            variant="compact"
            label="Pending Approval"
            value={formatInteger(summary.pendingApprovalCount)}
            subtext={`${formatCurrency(summary.pendingApprovalValue)} value`}
            icon="hourglass_top"
            iconTone="tertiary"
          />
          <KpiCard
            variant="compact"
            label="Approved This Month"
            value={formatInteger(summary.approvedThisMonthCount)}
            subtext={summary.avgSlaDaysLabel}
            icon="verified"
            iconTone="secondary"
          />
          <KpiCard
            variant="compact"
            label="Total Committed"
            value={formatCompactCurrency(summary.totalCommittedAmount)}
            subtext={summary.budgetUtilizationLabel}
            icon="payments"
            iconTone="primary"
          />
        </div>
      ) : null}

      {/* Filter & Search Toolbar */}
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
              placeholder="Search by ID, title, or vendor..."
              aria-label="Search requisitions by ID, title, or vendor"
              className="w-full h-[38px] pl-10 pr-3 rounded-xl bg-surface-container-low text-on-surface text-body-sm placeholder:text-on-surface-variant focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 transition-all"
            />
          </div>

          <div className="relative">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as RequisitionStatus | 'ALL');
                setPage(1);
              }}
              className="h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none focus:bg-surface-container-lowest transition-all"
            >
              <option value="ALL">Status: All</option>
              {ALL_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {REQUISITION_STATUS_LABELS[status]}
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
              aria-label="Filter by department"
              value={departmentFilter}
              onChange={(e) => {
                setDepartmentFilter(e.target.value);
                setPage(1);
              }}
              className="h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none focus:bg-surface-container-lowest transition-all"
            >
              <option value="ALL">Department: All</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>
            <Icon
              name="expand_more"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
            />
          </div>

          {/* Date Range Inputs */}
          <div className="flex items-center gap-space-xs">
            <input
              type="date"
              aria-label="Filter from date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="h-[38px] px-2.5 rounded-xl bg-surface-container-low text-on-surface text-label-md focus:outline-none focus:bg-surface-container-lowest"
            />
            <span className="text-on-surface-variant text-label-sm">to</span>
            <input
              type="date"
              aria-label="Filter to date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-[38px] px-2.5 rounded-xl bg-surface-container-low text-on-surface text-label-md focus:outline-none focus:bg-surface-container-lowest"
            />
          </div>

          {hasActiveFilters && (
            <Button size="sm" variant="subtle" onClick={handleResetFilters}>
              Clear Filters
            </Button>
          )}
        </div>

        {/* Sort By */}
        <div className="flex items-center gap-space-sm">
          <span className="text-label-md text-on-surface-variant whitespace-nowrap">
            Sort by:
          </span>
          <div className="relative">
            <select
              aria-label="Sort requisitions"
              value={sortBy}
              onChange={(e) => {
                setSortBy(
                  e.target.value as NonNullable<
                    RequisitionFilterParams['sortBy']
                  >
                );
                setPage(1);
              }}
              className="h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none focus:bg-surface-container-lowest transition-all"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="amount-desc">Amount: High-Low</option>
              <option value="amount-asc">Amount: Low-High</option>
              <option value="needed-by">Needed-By Date</option>
            </select>
            <Icon
              name="expand_more"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
            />
          </div>
        </div>
      </div>

      {/* Bulk Approval Bar (Approvers Only) */}
      {isApprover && selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-space-sm bg-inverse-surface text-inverse-on-surface px-space-md py-space-sm rounded-xl shadow-md">
          <div className="flex items-center gap-space-sm">
            <span className="text-title-md tabular-nums">
              {selectedIds.length} selected
            </span>
            <span className="text-body-sm text-inverse-on-surface/70">
              Within your approval limit and eligible for bulk approval
            </span>
          </div>
          <div className="flex items-center gap-space-sm">
            <Button
              size="sm"
              variant="primary-container"
              icon="done_all"
              disabled={bulkApproving}
              onClick={() => void handleBulkApprove()}
            >
              {bulkApproving ? 'Approving...' : 'Approve Selected'}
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

      {/* Data Table Card */}
      {loading ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={8} />
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load requisitions"
          message={error}
          endpoint="GET /requisitions"
          onRetry={() => void loadRequisitions()}
        />
      ) : (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
          {items.length === 0 ? (
            <EmptyState
              icon="receipt_long"
              title="No requisitions found"
              description={
                hasActiveFilters
                  ? 'No requisitions match your current search or filter criteria.'
                  : 'There are currently no requisitions recorded in the system.'
              }
              action={
                hasActiveFilters ? (
                  <Button variant="subtle" onClick={handleResetFilters}>
                    Reset Filters
                  </Button>
                ) : isRequester ? (
                  <Link
                    href="/requisitions/new"
                    className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
                  >
                    <Icon name="add" className="text-lg" />
                    New Requisition
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-surface-container-low">
                      {isApprover && (
                        <th className="py-3 pl-space-md pr-2 w-10">
                          <input
                            type="checkbox"
                            aria-label="Select all eligible requisitions"
                            checked={allSelectableChecked}
                            disabled={approvableItems.length === 0}
                            onChange={toggleSelectAll}
                            className="w-4 h-4 rounded accent-primary-container cursor-pointer disabled:opacity-40"
                          />
                        </th>
                      )}
                      <th className="py-3 px-space-sm text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                        Requisition ID
                      </th>
                      <th className="py-3 px-space-sm text-label-sm uppercase text-on-surface-variant">
                        Title
                      </th>
                      <th className="py-3 px-space-sm text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                        Requester
                      </th>
                      <th className="py-3 px-space-sm text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                        Vendor
                      </th>
                      <th className="py-3 px-space-sm text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                        Needed-By Date
                      </th>
                      <th className="py-3 px-space-sm text-label-sm uppercase text-on-surface-variant text-right whitespace-nowrap">
                        Total Amount
                      </th>
                      <th className="py-3 px-space-sm text-label-sm uppercase text-on-surface-variant whitespace-nowrap">
                        Status
                      </th>
                      <th className="py-3 pl-space-sm pr-space-md text-label-sm uppercase text-on-surface-variant text-right whitespace-nowrap">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container/60">
                    {items.map((req) => {
                      const canBulkSelect =
                        isApprover &&
                        canApproveOrReject(req.status) &&
                        canApproveAmount(req.totalAmount);
                      const exceedsLimit =
                        isApprover &&
                        canApproveOrReject(req.status) &&
                        !canApproveAmount(req.totalAmount);

                      return (
                        <tr
                          key={req.id}
                          className="hover:bg-surface-container-low/70 transition-colors"
                        >
                          {isApprover && (
                            <td className="py-3.5 pl-space-md pr-2">
                              <input
                                type="checkbox"
                                aria-label={`Select ${req.requisitionNumber}`}
                                disabled={!canBulkSelect}
                                checked={selectedIds.includes(req.id)}
                                onChange={() => toggleSelectRow(req.id)}
                                title={
                                  exceedsLimit
                                    ? 'Exceeds your approval limit'
                                    : undefined
                                }
                                className="w-4 h-4 rounded accent-primary-container cursor-pointer disabled:opacity-30"
                              />
                            </td>
                          )}
                          <td className="py-3.5 px-space-sm text-label-lg text-primary whitespace-nowrap">
                            <Link
                              href={`/requisitions/${encodeURIComponent(req.id)}`}
                              className="hover:underline"
                            >
                              {req.requisitionNumber}
                            </Link>
                          </td>
                          <td className="py-3.5 px-space-sm min-w-[200px]">
                            <Link
                              href={`/requisitions/${encodeURIComponent(req.id)}`}
                              className="block"
                            >
                              <div className="text-title-md text-on-surface truncate max-w-xs hover:text-primary transition-colors">
                                {req.title}
                              </div>
                              <div className="text-label-sm text-on-surface-variant">
                                {req.department}
                              </div>
                            </Link>
                          </td>
                          <td className="py-3.5 px-space-sm whitespace-nowrap">
                            <div className="flex items-center gap-space-sm">
                              <UserAvatar
                                name={req.requesterName}
                                initials={req.requesterInitials}
                                size="sm"
                                tone={req.requesterAvatarTone ?? 'primary'}
                              />
                              <span className="text-body-sm text-on-surface">
                                {req.requesterName}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-space-sm text-body-sm text-on-surface-variant whitespace-nowrap">
                            {req.vendorName}
                          </td>
                          <td className="py-3.5 px-space-sm text-body-sm text-on-surface-variant whitespace-nowrap">
                            {formatDisplayDate(req.neededByDate)}
                          </td>
                          <td className="py-3.5 px-space-sm text-right whitespace-nowrap">
                            <div className="text-title-md text-on-surface tabular-nums">
                              {formatCurrency(req.totalAmount)}
                            </div>
                            {exceedsLimit && (
                              <span className="text-label-sm text-error">
                                Over limit
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-space-sm whitespace-nowrap">
                            <StatusBadge status={req.status} />
                          </td>
                          <td className="py-3.5 pl-space-sm pr-space-md text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  router.push(
                                    `/requisitions/${encodeURIComponent(req.id)}`
                                  )
                                }
                                title="View Requisition Details"
                                aria-label={`View ${req.requisitionNumber}`}
                                className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer"
                              >
                                <Icon name="visibility" className="text-lg" />
                              </button>
                              {isRequester && canEditRequisition(req.status) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    router.push(
                                      `/requisitions/${encodeURIComponent(req.id)}/edit`
                                    )
                                  }
                                  title="Edit Requisition"
                                  aria-label={`Edit ${req.requisitionNumber}`}
                                  className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-high hover:text-primary transition-colors cursor-pointer"
                                >
                                  <Icon name="edit" className="text-lg" />
                                </button>
                              )}
                              {isApprover && canApproveOrReject(req.status) && (
                                <>
                                  <button
                                    type="button"
                                    disabled={
                                      actionBusyId === req.id || exceedsLimit
                                    }
                                    onClick={() =>
                                      void handleSingleApprove(req)
                                    }
                                    title={
                                      exceedsLimit
                                        ? 'Amount exceeds your approval limit'
                                        : 'Approve Requisition'
                                    }
                                    aria-label={`Approve ${req.requisitionNumber}`}
                                    className="p-1.5 rounded-lg text-primary hover:bg-primary-fixed transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                  >
                                    <Icon
                                      name="check_circle"
                                      className="text-lg"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionBusyId === req.id}
                                    onClick={() => setRejectTarget(req)}
                                    title="Reject Requisition"
                                    aria-label={`Reject ${req.requisitionNumber}`}
                                    className="p-1.5 rounded-lg text-error hover:bg-error-container transition-colors cursor-pointer disabled:opacity-35"
                                  >
                                    <Icon name="cancel" className="text-lg" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Pagination Bar */}
              <div className="bg-surface-container-low px-space-md py-3 flex flex-wrap items-center justify-between gap-space-md">
                <span className="text-body-sm text-on-surface-variant tabular-nums">
                  Showing{' '}
                  <strong className="text-title-md text-on-surface">
                    {rangeStart}–{rangeEnd}
                  </strong>{' '}
                  of{' '}
                  <strong className="text-title-md text-on-surface">
                    {formatInteger(totalResults)}
                  </strong>{' '}
                  results
                </span>
                <div className="flex items-center gap-space-xs">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-lowest text-on-surface-variant text-label-md hover:bg-surface-container-high transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Icon name="chevron_left" className="text-base" />
                    Previous
                  </button>
                  <span className="px-3 py-1.5 rounded-lg bg-primary-container text-on-primary-container text-label-md tabular-nums">
                    {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-lowest text-on-surface-variant text-label-md hover:bg-surface-container-high transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Next
                    <Icon name="chevron_right" className="text-base" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Mandatory Rejection Reason Modal */}
      <ActionReasonModal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject ${rejectTarget?.requisitionNumber ?? ''}`}
        subtitle="Provide a mandatory rejection reason that will be recorded in the audit log and sent to the requester."
        label="Rejection Reason"
        placeholder="e.g., Exceeds Q2 department hardware budget cap or missing competitive vendor quote."
        confirmLabel="Confirm Rejection"
        confirmVariant="danger"
        submitting={Boolean(actionBusyId)}
        onConfirm={(reason) => void handleConfirmReject(reason)}
      />
    </div>
  );
}

export default function RequisitionsListingPage() {
  return (
    <Suspense fallback={<LoadingTableSkeleton rows={6} />}>
      <RequisitionsListingContent />
    </Suspense>
  );
}
