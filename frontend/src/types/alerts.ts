export type AlertStatusFilter = 'active' | 'dismissed' | 'all';
export type OverdueAlertStatus = 'ACTIVE' | 'DISMISSED';
export type AlertPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type DueDateSource = 'NEEDED_BY' | 'EXPECTED_DELIVERY_DATE' | 'BOTH';

export interface AlertLineItem {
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
  dismissedBy: {
    id: string;
    name: string;
    role: 'REQUESTER' | 'APPROVER';
  };
  dismissedAt: string;
  comment: string | null;
}

export interface OverdueAlert {
  requisitionId: string;
  requisitionNumber: string;
  title: string;
  vendorName: string;
  department: string;
  priority: AlertPriority;
  requester: {
    id: string;
    name: string;
    email: string;
    department: string;
  };
  neededBy: string | null;
  expectedDeliveryDate: string | null;
  dueDate: string;
  dueDateSource: DueDateSource;
  daysOverdue: number;
  openLines: number;
  outstandingValue: number;
  lines: AlertLineItem[];
  status: OverdueAlertStatus;
  dismissal: AlertDismissal | null;
}

export interface OverdueAlertPage {
  items: OverdueAlert[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: {
    active: number;
    dismissed: number;
  };
}

export interface OverdueAlertsQuery {
  status?: AlertStatusFilter;
  page?: number;
  pageSize?: number;
}

export interface DismissOverdueAlertPayload {
  comment?: string | null;
}