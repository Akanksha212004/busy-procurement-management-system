import type { RequisitionPriority, RequisitionStatus } from './requisition';

export interface TrendPoint {
  weekStart: string;
  weekEnd: string;
  created: number;
  submitted: number;
  submittedAmount: number;
  approved: number;
  rejected: number;
}

export interface TrendsResult {
  weeks: number;
  timezone: 'UTC';
  from: string;
  to: string;
  points: TrendPoint[];
  totals: Omit<TrendPoint, 'weekStart' | 'weekEnd'>;
}

export interface StatusBucket {
  status: RequisitionStatus;
  count: number;
  totalAmount: number;
  percentage: number;
}

export interface StatusDistribution {
  archived: 'active' | 'archived' | 'all';
  total: number;
  totalAmount: number;
  items: StatusBucket[];
}

export interface SpendWeek {
  weekStart: string;
  weekEnd: string;
  orders: number;
  committed: number;
}

export interface SpendGroup {
  name: string;
  orders: number;
  committed: number;
}

export interface SpendResult {
  weeks: number;
  timezone: 'UTC';
  from: string;
  to: string;
  summary: {
    orders: number;
    committed: number;
    received: number;
    outstanding: number;
  };
  weekly: SpendWeek[];
  byDepartment: SpendGroup[];
  byVendor: SpendGroup[];
}

export interface OverdueCommitment {
  id: string;
  requisitionNumber: string;
  title: string;
  vendorName: string;
  department: string;
  priority: RequisitionPriority;
  purchaseOrderNumber: string | null;
  requester: { id: string; name: string; email: string; department: string };
  orderedAt: string | null;
  expectedDeliveryDate: string;
  daysOverdue: number;
  openLines: number;
  totalAmount: number;
  outstandingValue: number;
}

export interface OverdueCommitmentsPage {
  asOf: string;
  items: OverdueCommitment[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  summary: {
    requisitions: number;
    lines: number;
    outstandingValue: number;
  };
}

export interface OpenCommitmentExportQuery {
  overdue?: boolean;
  vendor?: string;
  department?: string;
  priority?: RequisitionPriority;
}
