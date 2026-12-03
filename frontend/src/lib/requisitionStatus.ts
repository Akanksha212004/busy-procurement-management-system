import type { RequisitionStatus } from '@/src/types';

export const REQUISITION_STATUS_LABELS: Record<RequisitionStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted (Pending Approval)',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ORDERED: 'Ordered (PO Issued)',
  RECEIVED: 'Received',
};

export const REQUISITION_STATUS_SHORT_LABELS: Record<
  RequisitionStatus,
  string
> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ORDERED: 'Ordered',
  RECEIVED: 'Received',
};

export function canEditRequisition(status: RequisitionStatus): boolean {
  return status === 'DRAFT';
}

export function canSubmitRequisition(status: RequisitionStatus): boolean {
  return status === 'DRAFT';
}

export function canCancelRequisition(status: RequisitionStatus): boolean {
  return status === 'DRAFT' || status === 'SUBMITTED';
}

export function canApproveOrReject(status: RequisitionStatus): boolean {
  return status === 'SUBMITTED';
}

export function canReceiveGoods(status: RequisitionStatus): boolean {
  return status === 'ORDERED';
}