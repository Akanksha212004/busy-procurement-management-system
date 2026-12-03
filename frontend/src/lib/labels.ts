import type { RequisitionPriority, RequisitionStatus } from '@/src/types';
import type { UserRole } from '@/src/types';

export const STATUS_LABELS: Record<RequisitionStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Waiting for approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ORDERED: 'Ordered',
  RECEIVED: 'Fully received',
};

export const PRIORITY_LABELS: Record<RequisitionPriority, string> = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export const EVENT_LABELS: Record<string, string> = {
  CREATED: 'Created',
  EDITED: 'Edited',
  SUBMITTED: 'Submitted',
  APPROVER_ASSIGNED: 'Approver assigned',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ORDERED: 'Marked as ordered',
  PARTIALLY_RECEIVED: 'Partial delivery recorded',
  RECEIVED: 'Fully received',
  DELIVERY_DATE_CHANGED: 'Delivery date changed',
  ALERT_DISMISSED: 'Late-delivery alert dismissed',
};

export function roleLabel(role: UserRole | string): string {
  if (role === 'APPROVER') return 'Approver';
  if (role === 'REQUESTER') return 'Requester';
  return role;
}

export function eventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] ?? eventType.replaceAll('_', ' ').toLowerCase();
}

export function dueDateSourceLabel(source: 'NEEDED_BY' | 'EXPECTED_DELIVERY_DATE' | 'BOTH'): string {
  if (source === 'NEEDED_BY') return 'Needed-by date';
  if (source === 'EXPECTED_DELIVERY_DATE') return 'Expected delivery date';
  return 'Needed-by and expected delivery are the same day';
}
