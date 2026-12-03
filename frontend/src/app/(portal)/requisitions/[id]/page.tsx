'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type { AuditEvent, Requisition } from '@/src/types';
import {
  ActionReasonModal,
  Button,
  ErrorState,
  Icon,
  LoadingTableSkeleton,
  PriorityBadge,
  StatusBadge,
  useToast,
} from '@/src/components/ui';
import { formatCurrency } from '@/src/lib/format';
import { formatDateTime, formatDisplayDate } from '@/src/lib/dates';
import {
  canApproveOrReject,
  canEditRequisition,
  canReceiveGoods,
  canSubmitRequisition,
  REQUISITION_STATUS_LABELS,
} from '@/src/lib/requisitionStatus';

export default function RequisitionDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, isApprover, isRequester, canApproveAmount } = useAuth();
  const { showToast } = useToast();

  const [requisition, setRequisition] = useState<Requisition | null>(null);
  const [history, setHistory] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);

  const loadRequisition = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [reqRes, histRes] = await Promise.all([
        requisitionsService.get(id),
        requisitionsService.history(id).catch(() => null),
      ]);
      setRequisition(reqRes.data);
      setHistory(histRes?.data.items ?? []);
    } catch (err) {
      setRequisition(null);
      setHistory([]);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadRequisition();
  }, [loadRequisition]);

  const handleApprove = async () => {
    if (!requisition) return;
    if (!canApproveAmount(requisition.totalAmount)) {
      showToast({
        message: `Total ${formatCurrency(requisition.totalAmount)} exceeds your approval limit (${formatCurrency(user?.approvalLimit ?? 0)}).`,
        tone: 'warning',
      });
      return;
    }
    setBusyAction('APPROVE');
    try {
      const res = await requisitionsService.approve(requisition.id);
      setRequisition(res.data);
      showToast({
        message: `${requisition.requisitionNumber} approved.`,
        tone: 'success',
      });
      void loadRequisition();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSubmitDraft = async () => {
    if (!requisition) return;
    setBusyAction('SUBMIT');
    try {
      const res = await requisitionsService.submit(requisition.id);
      setRequisition(res.data);
      showToast({
        message: `${requisition.requisitionNumber} submitted for approval.`,
        tone: 'success',
      });
      void loadRequisition();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleArchiveToggle = async () => {
    if (!requisition) return;
    setBusyAction('ARCHIVE');
    try {
      const res = requisition.isArchived
        ? await requisitionsService.restore(requisition.id)
        : await requisitionsService.archive(requisition.id);
      setRequisition(res.data);
      showToast({
        message: requisition.isArchived
          ? `${requisition.requisitionNumber} restored.`
          : `${requisition.requisitionNumber} archived.`,
        tone: 'info',
      });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRejectConfirm = async (reason: string) => {
    if (!requisition) return;
    setBusyAction('REJECT');
    try {
      const res = await requisitionsService.reject(requisition.id, reason);
      setRequisition(res.data);
      setRejectModalOpen(false);
      showToast({
        message: `${requisition.requisitionNumber} rejected.`,
        tone: 'info',
      });
      void loadRequisition();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-surface-container-lowest rounded-xl shadow-sm">
        <LoadingTableSkeleton rows={7} />
      </div>
    );
  }

  if (error || !requisition) {
    return (
      <div className="flex flex-col gap-space-md">
        <div>
          <Link
            href="/requisitions"
            className="inline-flex items-center gap-1 text-label-lg text-primary hover:underline"
          >
            <Icon name="arrow_back" className="text-base" />
            Back to Requisitions
          </Link>
        </div>
        <ErrorState
          title="Unable to load requisition details"
          message={error ?? 'Requisition record was not found.'}
          endpoint={id ? `GET /requisitions/${id}` : undefined}
          onRetry={() => void loadRequisition()}
        />
      </div>
    );
  }

  const lineItems = requisition.lineItems ?? [];
  const exceedsApprovalLimit =
    isApprover &&
    canApproveOrReject(requisition.status) &&
    !canApproveAmount(requisition.totalAmount);

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Top Header & Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md bg-surface-container-lowest p-space-lg rounded-xl shadow-sm">
        <div className="flex flex-col gap-space-xs min-w-0">
          <div className="flex items-center gap-space-sm text-label-md text-on-surface-variant">
            <Link
              href="/requisitions"
              className="hover:text-primary transition-colors"
            >
              Requisitions
            </Link>
            <span>/</span>
            <span className="text-on-surface font-semibold">
              {requisition.requisitionNumber}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-space-sm">
            <h1 className="text-headline-md text-on-surface truncate">
              {requisition.title}
            </h1>
            <StatusBadge
              status={requisition.status}
              labelOverride={REQUISITION_STATUS_LABELS[requisition.status]}
            />
            <PriorityBadge priority={requisition.priority} />
          </div>
        </div>

        {/* Role-Based Lifecycle Action Buttons */}
        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          {isApprover && canApproveOrReject(requisition.status) && (
            <>
              <Button
                variant="danger"
                icon="close"
                disabled={busyAction !== null}
                onClick={() => setRejectModalOpen(true)}
              >
                Reject
              </Button>
              <Button
                variant="primary"
                icon="check_circle"
                disabled={busyAction !== null || exceedsApprovalLimit}
                title={
                  exceedsApprovalLimit
                    ? `Exceeds your approval limit (${formatCurrency(user?.approvalLimit ?? 0)})`
                    : undefined
                }
                onClick={() => void handleApprove()}
              >
                {busyAction === 'APPROVE'
                  ? 'Approving...'
                  : 'Approve Requisition'}
              </Button>
            </>
          )}

          {isRequester && canEditRequisition(requisition.status) && (
            <Button
              variant="surface"
              icon="edit"
              onClick={() =>
                router.push(
                  `/requisitions/${encodeURIComponent(requisition.id)}/edit`
                )
              }
            >
              Edit Requisition
            </Button>
          )}

          {isRequester && canSubmitRequisition(requisition.status) && (
            <Button
              variant="primary"
              icon="send"
              disabled={busyAction !== null}
              onClick={() => void handleSubmitDraft()}
            >
              {busyAction === 'SUBMIT'
                ? 'Submitting...'
                : 'Submit for Approval'}
            </Button>
          )}

          {isRequester && requisition.status === 'DRAFT' && (
            <Button
              variant="subtle"
              icon={requisition.isArchived ? 'unarchive' : 'archive'}
              disabled={busyAction !== null}
              onClick={() => void handleArchiveToggle()}
            >
              {requisition.isArchived ? 'Restore' : 'Archive'}
            </Button>
          )}

          {canReceiveGoods(requisition.status) && (
            <Link
              href={`/receiving?id=${encodeURIComponent(requisition.id)}`}
              className="inline-flex items-center gap-1.5 px-space-md py-space-sm rounded-xl bg-secondary-container text-on-secondary-fixed text-label-lg hover:bg-primary-fixed transition-colors whitespace-nowrap"
            >
              <Icon name="inventory_2" className="text-lg" />
              Record Receiving
            </Link>
          )}
        </div>
      </div>

      {/* Approval Limit Warning Banner */}
      {exceedsApprovalLimit && (
        <div
          role="alert"
          className="bg-error-container text-on-error-container px-space-lg py-space-md rounded-xl flex items-start gap-space-sm"
        >
          <Icon name="gpp_maybe" className="text-xl shrink-0 mt-0.5" />
          <div className="text-body-sm">
            <p className="font-semibold">Approval Limit Exceeded</p>
            <p>
              This requisition totals{' '}
              <strong>{formatCurrency(requisition.totalAmount)}</strong>, which
              exceeds your configured approval authority of{' '}
              <strong>{formatCurrency(user?.approvalLimit ?? 0)}</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Decision Comment Banner */}
      {requisition.decisionComment && (
        <div
          className={`px-space-lg py-space-md rounded-xl flex items-start gap-space-sm ${
            requisition.status === 'REJECTED'
              ? 'bg-error-container/70 text-on-error-container'
              : 'bg-primary-fixed/60 text-on-primary-fixed'
          }`}
        >
          <Icon
            name={requisition.status === 'REJECTED' ? 'cancel' : 'verified'}
            className="text-xl shrink-0 mt-0.5"
          />
          <div className="text-body-sm">
            <p className="font-semibold">
              {requisition.status === 'REJECTED'
                ? 'Rejection Reason'
                : 'Approver Comment'}
            </p>
            <p>{requisition.decisionComment}</p>
          </div>
        </div>
      )}

      {/* Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
        {/* Left 8 cols */}
        <div className="lg:col-span-8 flex flex-col gap-space-lg min-w-0">
          {/* Summary Card */}
          <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-lg">
            <div className="flex items-center justify-between gap-space-sm">
              <h2 className="text-title-lg text-on-surface">
                Requisition Summary
              </h2>
              {requisition.purchaseOrderNumber && (
                <span className="text-label-sm uppercase text-primary bg-primary-fixed px-space-sm py-1 rounded-lg">
                  PO: {requisition.purchaseOrderNumber}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-space-md bg-surface-container-low p-space-md rounded-xl">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Vendor
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {requisition.vendorName || '—'}
                </span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Requester
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {requisition.requester.name}
                </span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Department
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {requisition.department || '—'}
                </span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Needed-By
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {requisition.neededBy
                    ? formatDisplayDate(requisition.neededBy)
                    : '—'}
                </span>
              </div>
            </div>

            {requisition.description && (
              <div className="flex flex-col gap-space-xs">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Description / Justification
                </span>
                <p className="text-body-md text-on-surface-variant leading-relaxed">
                  {requisition.description}
                </p>
              </div>
            )}
          </section>

          {/* Line Items Table */}
          <section className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
            <div className="p-space-lg flex items-center justify-between">
              <h2 className="text-title-lg text-on-surface">
                Line Items ({lineItems.length})
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-low">
                    <th className="py-3 px-space-lg text-label-sm uppercase text-on-surface-variant">
                      #
                    </th>
                    <th className="py-3 px-space-md text-label-sm uppercase text-on-surface-variant">
                      Item
                    </th>
                    <th className="py-3 px-space-md text-label-sm uppercase text-on-surface-variant text-right">
                      Qty
                    </th>
                    <th className="py-3 px-space-md text-label-sm uppercase text-on-surface-variant text-right">
                      Unit Price
                    </th>
                    <th className="py-3 px-space-lg text-label-sm uppercase text-on-surface-variant text-right">
                      Line Total
                    </th>
                  </tr>
                </thead>
                <tbody className="text-body-md text-on-surface">
                  {lineItems.map((item, idx) => (
                    <tr
                      key={item.id}
                      className={`hover:bg-surface-container-low/60 transition-colors ${
                        idx % 2 === 1 ? 'bg-surface-container-low/30' : ''
                      }`}
                    >
                      <td className="py-3.5 px-space-lg text-label-md text-primary whitespace-nowrap">
                        {item.lineNumber}
                      </td>
                      <td className="py-3.5 px-space-md">
                        <div className="font-medium text-on-surface">
                          {item.itemName}
                        </div>
                        {item.description && (
                          <div className="text-body-sm text-on-surface-variant">
                            {item.description}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-space-md text-right tabular-nums whitespace-nowrap">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="py-3.5 px-space-md text-right tabular-nums">
                        {formatCurrency(item.unitPrice)}
                      </td>
                      <td className="py-3.5 px-space-lg text-right font-semibold tabular-nums">
                        {formatCurrency(item.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-surface-container-low px-space-lg py-space-md flex items-center justify-between">
              <span className="text-label-lg text-on-surface-variant">
                Grand Total
              </span>
              <span className="text-headline-md text-on-surface tabular-nums">
                {formatCurrency(requisition.totalAmount)}
              </span>
            </div>
          </section>
        </div>

        {/* Right 4 cols: Audit Timeline */}
        <div className="lg:col-span-4 flex flex-col gap-space-lg min-w-0">
          <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-md">
            <h2 className="text-title-lg text-on-surface">
              Approval &amp; Activity Timeline
            </h2>
            {history.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant">
                No workflow activity recorded yet.
              </p>
            ) : (
              <div className="flex flex-col gap-space-md relative pl-6">
                <div className="absolute left-2.5 top-2 bottom-2 w-0.5 bg-surface-container-high" />
                {history.map((ev) => (
                  <div key={ev.id} className="relative flex flex-col gap-0.5">
                    <span className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-primary-fixed text-primary flex items-center justify-center">
                      <Icon name="check" className="text-xs" />
                    </span>
                    <span className="text-title-md text-on-surface">
                      {ev.eventType.replace(/_/g, ' ')}
                    </span>
                    <span className="text-body-sm text-on-surface-variant">
                      {ev.actor.name} ({ev.actor.role})
                    </span>
                    {ev.comment && (
                      <span className="text-body-sm text-on-surface italic">
                        &ldquo;{ev.comment}&rdquo;
                      </span>
                    )}
                    <span className="text-label-sm text-outline mt-0.5">
                      {formatDateTime(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <ActionReasonModal
        open={rejectModalOpen}
        onClose={() => setRejectModalOpen(false)}
        title={`Reject ${requisition.requisitionNumber}`}
        subtitle="Provide a clear rejection reason recorded in the audit log."
        label="Rejection Reason"
        placeholder="Enter details..."
        confirmLabel="Confirm Rejection"
        confirmVariant="danger"
        submitting={busyAction !== null}
        onConfirm={(reason) => void handleRejectConfirm(reason)}
      />
    </div>
  );
}