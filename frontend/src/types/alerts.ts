import type { AlertSeverity } from './analytics';

export type AlertCategory =
  | 'APPROVAL_OVERDUE'
  | 'DELIVERY_OVERDUE'
  | 'COMPLIANCE_HOLD'
  | 'INVOICE_VARIANCE'
  | 'BUDGET_THRESHOLD';

export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface OverdueAlert {
  id: string;
  severity: AlertSeverity;
  category: AlertCategory;
  status: AlertStatus;
  referenceId: string;
  referenceNumber: string;
  referenceType: 'REQUISITION' | 'PURCHASE_ORDER';
  title: string;
  description: string;
  assignedToName: string;
  department: string;
  amount: number;
  daysOverdue: number;
  dueDate: string;
  createdAt: string;
  acknowledgedAt?: string;
  lastReminderSentAt?: string;
}

export interface AlertsSummary {
  totalOpen: number;
  criticalCount: number;
  highCount: number;
  warningCount: number;
  totalAtRiskAmount: number;
  avgOverdueDays: number;
}

export interface AlertFilterParams {
  search?: string;
  severity?: AlertSeverity | 'ALL';
  category?: AlertCategory | 'ALL';
  status?: AlertStatus | 'ALL';
  page?: number;
  pageSize?: number;
}

export interface AlertsListResponse {
  items: OverdueAlert[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AlertsSummary;
}

export interface AcknowledgeAlertPayload {
  note?: string;
}

export interface SendReminderPayload {
  message?: string;
}
