'use client';

import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import { commentSchema, type CommentFormValues } from '@/src/schemas';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type { Requisition } from '@/src/types';
import {
  ActionReasonModal,
  Button,
  ErrorState,
  Icon,
  LoadingTableSkeleton,
  StatusBadge,
  TextareaInput,
  useToast,
} from '@/src/components/ui';
import { formatCurrency } from '@/src/lib/format';
import { formatDateTime, formatDisplayDate } from '@/src/lib/dates';
import {
  canApproveOrReject,
  canCancelRequisition,
  canEditRequisition,
  canReceiveGoods,
  canSubmitRequisition,
  REQUISITION_STATUS_LABELS,
} from '@/src/lib/requisitionStatus';

type ReasonActionType = 'REJECT' | 'REQUEST_CHANGES' | 'CANCEL' | null;

export default function RequisitionDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, isApprover, isRequester, canApproveAmount } = useAuth();
  const { showToast } = useToast();

  const [requisition, setRequisition] = useState<Requisition | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [reasonModal, setReasonModal] = useState<ReasonActionType>(null);

  const commentForm = useForm<CommentFormValues>({
    resolver: zodResolver(commentSchema),
    defaultValues: { body: '' },
  });

  const loadRequisition = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const response = await requisitionsService.getById(id);
      setRequisition(response.data);
    } catch (err) {
      setRequisition(null);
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
      const res = await requisitionsService.submitDraft(requisition.id);
      setRequisition(res.data);
      showToast({
        message: `${requisition.requisitionNumber} submitted for approval.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleReasonConfirm = async (reason: string) => {
    if (!requisition || !reasonModal) return;
    setBusyAction(reasonModal);
    try {
      let res;
      if (reasonModal === 'REJECT') {
        res = await requisitionsService.reject(requisition.id, reason);
      } else if (reasonModal === 'REQUEST_CHANGES') {
        res = await requisitionsService.requestChanges(requisition.id, reason);
      } else {
        res = await requisitionsService.cancel(requisition.id, reason);
      }
      setRequisition(res.data);
      setReasonModal(null);
      showToast({
        message:
          reasonModal === 'REJECT'
            ? `${requisition.requisitionNumber} rejected.`
            : reasonModal === 'REQUEST_CHANGES'
              ? `Changes requested on ${requisition.requisitionNumber}.`
              : `${requisition.requisitionNumber} cancelled.`,
        tone: 'info',
      });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const onPostComment = commentForm.handleSubmit(async (values) => {
    if (!requisition) return;
    try {
      const res = await requisitionsService.addComment(
        requisition.id,
        values.body
      );
      setRequisition((prev) =>
        prev ? { ...prev, comments: [...prev.comments, res.data] } : prev
      );
      commentForm.reset({ body: '' });
      showToast({ message: 'Comment posted.', tone: 'success' });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    }
  });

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
          <div className="flex flex-wrap items-center gap-space-md">
            <h1 className="text-headline-md text-on-surface truncate">
              {requisition.title}
            </h1>
            <StatusBadge
              status={requisition.status}
              labelOverride={REQUISITION_STATUS_LABELS[requisition.status]}
            />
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
                onClick={() => setReasonModal('REJECT')}
              >
                Reject
              </Button>
              <Button
                variant="subtle"
                icon="edit_note"
                disabled={busyAction !== null}
                onClick={() => setReasonModal('REQUEST_CHANGES')}
              >
                Request Changes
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

          {isRequester && canCancelRequisition(requisition.status) && (
            <Button
              variant="danger"
              icon="block"
              disabled={busyAction !== null}
              onClick={() => setReasonModal('CANCEL')}
            >
              Cancel
            </Button>
          )}

          {canReceiveGoods(requisition.status) && (
            <Link
              href={
                requisition.purchaseOrderId
                  ? `/receiving?po=${encodeURIComponent(requisition.purchaseOrderId)}`
                  : '/receiving'
              }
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
              <strong>{formatCurrency(user?.approvalLimit ?? 0)}</strong>. You
              may request changes, reject with a reason, or escalate to a higher
              approver tier.
            </p>
          </div>
        </div>
      )}

      {/* Rejection or Changes Requested Banner */}
      {requisition.rejectionReason && (
        <div className="bg-error-container/70 text-on-error-container px-space-lg py-space-md rounded-xl flex items-start gap-space-sm">
          <Icon name="cancel" className="text-xl shrink-0 mt-0.5" />
          <div className="text-body-sm">
            <p className="font-semibold">Rejection Reason</p>
            <p>{requisition.rejectionReason}</p>
          </div>
        </div>
      )}
      {requisition.changesRequestedNote && (
        <div className="bg-tertiary-fixed text-on-tertiary-fixed px-space-lg py-space-md rounded-xl flex items-start gap-space-sm">
          <Icon name="edit_note" className="text-xl shrink-0 mt-0.5" />
          <div className="text-body-sm">
            <p className="font-semibold">Changes Requested by Approver</p>
            <p>{requisition.changesRequestedNote}</p>
          </div>
        </div>
      )}

      {/* Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
        {/* Left 8 cols */}
        <div className="lg:col-span-8 flex flex-col gap-space-lg min-w-0">
          {/* Requisition Summary Card */}
          <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-lg">
            <div className="flex items-center justify-between gap-space-sm">
              <h2 className="text-title-lg text-on-surface">
                Requisition Summary
              </h2>
              <div className="flex items-center gap-space-xs">
                {requisition.purchaseOrderNumber && (
                  <span className="text-label-sm uppercase text-primary bg-primary-fixed px-space-sm py-1 rounded-lg">
                    {requisition.purchaseOrderNumber}
                  </span>
                )}
                {requisition.fiscalTag && (
                  <span className="text-label-sm uppercase text-on-surface-variant bg-surface-container px-space-sm py-1 rounded-lg">
                    {requisition.fiscalTag}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-space-md bg-surface-container-low p-space-md rounded-xl">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Vendor
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {requisition.vendorName}
                </span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Requester
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {requisition.requesterName}
                </span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Department
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {requisition.department}
                </span>
              </div>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  Needed-By
                </span>
                <span className="text-title-md text-on-surface truncate">
                  {formatDisplayDate(requisition.neededByDate)}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-space-xs">
              <span className="text-label-sm uppercase text-on-surface-variant">
                Business Justification
              </span>
              <p className="text-body-md text-on-surface-variant leading-relaxed">
                {requisition.justification}
              </p>
            </div>
          </section>

          {/* Line Items Table Card */}
          <section className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
            <div className="p-space-lg flex items-center justify-between">
              <h2 className="text-title-lg text-on-surface">
                Line Items ({requisition.lineItems.length})
              </h2>
              <span className="text-label-md text-on-surface-variant">
                Currency: {requisition.currency ?? 'USD ($)'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-low">
                    <th className="py-3 px-space-lg text-label-sm uppercase text-on-surface-variant">
                      SKU
                    </th>
                    <th className="py-3 px-space-md text-label-sm uppercase text-on-surface-variant">
                      Description
                    </th>
                    <th className="py-3 px-space-md text-label-sm uppercase text-on-surface-variant text-right">
                      Qty
                    </th>
                    <th className="py-3 px-space-md text-label-sm uppercase text-on-surface-variant text-right">
                      Unit Price
                    </th>
                    <th className="py-3 px-space-lg text-label-sm uppercase text-on-surface-variant text-right">
                      Subtotal
                    </th>
                  </tr>
                </thead>
                <tbody className="text-body-md text-on-surface">
                  {requisition.lineItems.map((item, idx) => (
                    <tr
                      key={item.id}
                      className={`hover:bg-surface-container-low/60 transition-colors ${
                        idx % 2 === 1 ? 'bg-surface-container-low/30' : ''
                      }`}
                    >
                      <td className="py-3.5 px-space-lg text-label-md text-primary whitespace-nowrap">
                        {item.sku}
                      </td>
                      <td className="py-3.5 px-space-md">
                        <div className="font-medium text-on-surface">
                          {item.name}
                        </div>
                        {item.description && (
                          <div className="text-body-sm text-on-surface-variant">
                            {item.description}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-space-md text-right tabular-nums">
                        {item.quantity}
                      </td>
                      <td className="py-3.5 px-space-md text-right tabular-nums">
                        {formatCurrency(item.unitPrice)}
                      </td>
                      <td className="py-3.5 px-space-lg text-right font-semibold tabular-nums">
                        {formatCurrency(item.quantity * item.unitPrice)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-surface-container-low px-space-lg py-space-md flex flex-col gap-1">
              <div className="flex items-center justify-between text-body-sm text-on-surface-variant">
                <span>Subtotal</span>
                <span className="tabular-nums">
                  {formatCurrency(requisition.subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-body-sm text-on-surface-variant">
                <span>Estimated Tax</span>
                <span className="tabular-nums">
                  {formatCurrency(requisition.estimatedTax)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 mt-1 border-t border-surface-container-high">
                <span className="text-label-lg text-on-surface-variant">
                  Grand Total
                </span>
                <span className="text-headline-md text-on-surface tabular-nums">
                  {formatCurrency(requisition.totalAmount)}
                </span>
              </div>
            </div>
          </section>
        </div>

        {/* Right 4 cols: Timeline & Comments */}
        <div className="lg:col-span-4 flex flex-col gap-space-lg min-w-0">
          {/* Approval & Activity Timeline */}
          <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-md">
            <h2 className="text-title-lg text-on-surface">
              Approval &amp; Activity Timeline
            </h2>
            {requisition.timeline.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant">
                No workflow activity recorded yet.
              </p>
            ) : (
              <div className="flex flex-col gap-space-md relative pl-6">
                <div className="absolute left-2.5 top-2 bottom-2 w-0.5 bg-surface-container-high" />
                {requisition.timeline.map((step) => (
                  <div
                    key={step.id}
                    className="relative flex flex-col gap-0.5"
                  >
                    {step.state === 'completed' ? (
                      <span className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-primary-fixed text-primary flex items-center justify-center">
                        <Icon name="check" className="text-xs" />
                      </span>
                    ) : step.state === 'rejected' ? (
                      <span className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-error-container text-error flex items-center justify-center">
                        <Icon name="close" className="text-xs" />
                      </span>
                    ) : step.state === 'current' ? (
                      <span className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-tertiary-fixed text-tertiary flex items-center justify-center">
                        <span className="w-2 h-2 rounded-full bg-tertiary" />
                      </span>
                    ) : (
                      <span className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-surface-container-high flex items-center justify-center">
                        <span className="w-2 h-2 rounded-full bg-outline" />
                      </span>
                    )}

                    <span
                      className={`text-title-md ${
                        step.state === 'current'
                          ? 'text-tertiary'
                          : step.state === 'rejected'
                            ? 'text-error'
                            : 'text-on-surface'
                      }`}
                    >
                      {step.title}
                    </span>
                    <span className="text-body-sm text-on-surface-variant">
                      {step.subtitle}
                    </span>
                    <span className="text-label-sm text-outline mt-0.5">
                      {formatDateTime(step.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Comments Card */}
          <section className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-md">
            <div className="flex items-center justify-between">
              <h2 className="text-title-lg text-on-surface">Comments</h2>
              <span className="text-label-sm text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-full tabular-nums">
                {requisition.comments.length}
              </span>
            </div>

            {requisition.comments.length === 0 ? (
              <p className="text-body-sm text-on-surface-variant">
                No comments yet. Start an internal discussion below.
              </p>
            ) : (
              <div className="flex flex-col gap-space-md">
                {requisition.comments.map((comment) => (
                  <div
                    key={comment.id}
                    className="bg-surface-container-low p-space-md rounded-xl flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-title-md text-on-surface">
                        {comment.authorName}
                        {comment.authorRole ? ` (${comment.authorRole})` : ''}
                      </span>
                      <span className="text-label-sm text-outline shrink-0">
                        {formatDateTime(comment.timestamp)}
                      </span>
                    </div>
                    <p className="text-body-sm text-on-surface-variant">
                      {comment.body}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <form
              className="flex flex-col gap-space-sm pt-space-xs"
              onSubmit={onPostComment}
              noValidate
            >
              <TextareaInput
                rows={2}
                placeholder="Add an internal note or question..."
                aria-label="Add comment"
                hasError={Boolean(commentForm.formState.errors.body)}
                {...commentForm.register('body')}
              />
              {commentForm.formState.errors.body && (
                <p className="text-label-sm text-error" role="alert">
                  {commentForm.formState.errors.body.message}
                </p>
              )}
              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={commentForm.formState.isSubmitting}
                >
                  {commentForm.formState.isSubmitting
                    ? 'Posting...'
                    : 'Post Comment'}
                </Button>
              </div>
            </form>
          </section>
        </div>
      </div>

      {/* Reason Modal for Reject / Request Changes / Cancel */}
      <ActionReasonModal
        open={reasonModal !== null}
        onClose={() => setReasonModal(null)}
        title={
          reasonModal === 'REJECT'
            ? `Reject ${requisition.requisitionNumber}`
            : reasonModal === 'REQUEST_CHANGES'
              ? `Request Changes on ${requisition.requisitionNumber}`
              : `Cancel ${requisition.requisitionNumber}`
        }
        subtitle={
          reasonModal === 'REJECT'
            ? 'Provide a clear rejection reason recorded in the audit log.'
            : reasonModal === 'REQUEST_CHANGES'
              ? 'Describe the revisions needed before resubmission.'
              : 'Provide a reason for cancelling this requisition.'
        }
        label={
          reasonModal === 'REJECT'
            ? 'Rejection Reason'
            : reasonModal === 'REQUEST_CHANGES'
              ? 'Requested Changes'
              : 'Cancellation Reason'
        }
        placeholder="Enter details..."
        confirmLabel={
          reasonModal === 'REJECT'
            ? 'Confirm Rejection'
            : reasonModal === 'REQUEST_CHANGES'
              ? 'Send Change Request'
              : 'Confirm Cancellation'
        }
        confirmVariant={
          reasonModal === 'REQUEST_CHANGES' ? 'primary-container' : 'danger'
        }
        submitting={busyAction !== null}
        onConfirm={(reason) => void handleReasonConfirm(reason)}
      />
    </div>
  );
}
