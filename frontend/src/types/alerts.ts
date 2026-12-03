import type { RequisitionPriority } from './requisition';
import type { UserRole } from './auth';

export interface AlertLine {
  lineItemId: string;
  lineNumber: number;
  itemName: string;
  unit: string;
  orderedQuantity: number;
  receivedQuantity: number;
  outstandingQuantity: number;
}

export interface AlertDismissal {
  id: string;
  dismissedBy: { id: string; name: string; role: UserRole };
  dismissedAt: string;
  comment: string | null;
}

export interface OverdueAlert {
  requisitionId: string;
  requisitionNumber: string;
  title: string;
  vendorName: string;
  department: string;
  priority: RequisitionPriority;
  requester: { id: string; name: string; email: string; department: string };
  neededBy: string | null;
  expectedDeliveryDate: string | null;
  dueDate: string;
  dueDateSource: 'NEEDED_BY' | 'EXPECTED_DELIVERY_DATE' | 'BOTH';
  daysOverdue: number;
  openLines: number;
  outstandingValue: number;
  lines: AlertLine[];
  status: 'ACTIVE' | 'DISMISSED';
  dismissal: AlertDismissal | null;
}

export interface OverdueAlertPage {
  items: OverdueAlert[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: { active: number; dismissed: number };
}

export type AlertListStatus = 'active' | 'dismissed' | 'all';
