import type { RequisitionStatus } from '@/src/types';

export const REQUISITION_STATUS_LABELS: Record<RequisitionStatus, string> = {
  DRAFT: 'Draft',
  PENDING_APPROVAL: 'Pending Approval',
  CHANGES_REQUESTED: 'Changes Requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ORDERED: 'Ordered (PO Issued)',
  PARTIALLY_RECEIVED: 'Partially Received',
  RECEIVED: 'Received',
  CANCELLED: 'Cancelled',
};

export const REQUISITION_STATUS_SHORT_LABELS: Record<RequisitionStatus, string> =
  {
    DRAFT: 'Draft',
    PENDING_APPROVAL: 'Pending',
    CHANGES_REQUESTED: 'Changes Req.',
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    ORDERED: 'Ordered',
    PARTIALLY_RECEIVED: 'Partial Receipt',
    RECEIVED: 'Received',
    CANCELLED: 'Cancelled',
  };

export function canEditRequisition(status: RequisitionStatus): boolean {
  return status === 'DRAFT' || status === 'CHANGES_REQUESTED';
}

export function canSubmitRequisition(status: RequisitionStatus): boolean {
  return status === 'DRAFT' || status === 'CHANGES_REQUESTED';
}

export function canCancelRequisition(status: RequisitionStatus): boolean {
  return (
    status === 'DRAFT' ||
    status === 'PENDING_APPROVAL' ||
    status === 'CHANGES_REQUESTED'
  );
}

export function canApproveOrReject(status: RequisitionStatus): boolean {
  return status === 'PENDING_APPROVAL';
}

export function canReceiveGoods(status: RequisitionStatus): boolean {
  return (
    status === 'APPROVED' ||
    status === 'ORDERED' ||
    status === 'PARTIALLY_RECEIVED'
  );
}
