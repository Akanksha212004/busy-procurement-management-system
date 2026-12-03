export type RequisitionStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'ORDERED'
  | 'RECEIVED';

export type RequisitionPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface PersonRef {
  id: string;
  name: string;
  email: string;
  department: string;
}

export interface RequisitionLineItem {
  id: string;
  lineNumber: number;
  itemName: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  /** Calculated by the server. Never send this from the client. */
  lineTotal: number;
  receivedQuantity: number;
  outstandingQuantity: number;
}

export interface Requisition {
  id: string;
  requisitionNumber: string;
  title: string;
  description: string;
  department: string;
  vendorName: string;
  priority: RequisitionPriority;
  status: RequisitionStatus;
  neededBy: string | null;
  totalAmount: number;
  lineItemCount: number;
  requester: PersonRef;
  assignedApprover: PersonRef | null;
  assignedAt: string | null;
  decidedAt: string | null;
  decidedBy: PersonRef | null;
  decisionComment: string | null;
  orderedAt: string | null;
  orderedBy: PersonRef | null;
  purchaseOrderNumber: string | null;
  expectedDeliveryDate: string | null;
  orderNotes: string | null;
  receivedAt: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Present on a single request. Omitted from list rows. */
  lineItems?: RequisitionLineItem[];
}

export interface RequisitionLineInput {
  id?: string;
  itemName: string;
  description?: string;
  quantity: number | string;
  unit?: string;
  unitPrice: number | string;
}

export interface RequisitionWritePayload {
  title: string;
  description?: string;
  department?: string;
  vendorName?: string;
  priority?: RequisitionPriority;
  neededBy?: string | null;
  lineItems?: RequisitionLineInput[];
}

export interface RequisitionListQuery {
  page?: number;
  pageSize?: number;
  status?: RequisitionStatus;
  archived?: 'active' | 'archived' | 'all';
  mine?: boolean;
  assignedToMe?: boolean;
  q?: string;
  sortBy?:
    | 'createdAt'
    | 'updatedAt'
    | 'totalAmount'
    | 'neededBy'
    | 'requisitionNumber'
    | 'title'
    | 'status'
    | 'priority'
    | 'submittedAt'
    | 'expectedDeliveryDate';
  sortOrder?: 'asc' | 'desc';
  priority?: RequisitionPriority;
  department?: string;
  vendor?: string;
  requesterId?: string;
  createdFrom?: string;
  createdTo?: string;
  neededFrom?: string;
  neededTo?: string;
  minAmount?: string;
  maxAmount?: string;
  overdue?: boolean;
}

export interface RequisitionPage {
  items: Requisition[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface EligibleApprover {
  id: string;
  name: string;
  email: string;
  department: string;
  approvalLimit: number;
}

export interface BulkApprovalItemResult {
  id: string;
  success: boolean;
  requisition?: Requisition;
  error?: { code: string; message: string; status: number };
}

export interface BulkApprovalResult {
  total: number;
  succeeded: number;
  failed: number;
  results: BulkApprovalItemResult[];
}

export type AuditEventType =
  | 'CREATED'
  | 'EDITED'
  | 'SUBMITTED'
  | 'APPROVER_ASSIGNED'
  | 'APPROVED'
  | 'REJECTED'
  | 'ORDERED'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'DELIVERY_DATE_CHANGED'
  | 'ALERT_DISMISSED';

export interface AuditEvent {
  id: string;
  eventType: AuditEventType | string;
  actor: { id: string; name: string; role: 'REQUESTER' | 'APPROVER' };
  previousStatus: RequisitionStatus;
  newStatus: RequisitionStatus;
  comment: string | null;
  assignedApprover: { id: string; name: string } | null;
  previousAssignedApprover: { id: string; name: string } | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface CountAmount {
  count: number;
  amount: number;
}

export interface CommitmentTotals {
  requisitions: number;
  lines: number;
  outstandingValue: number;
}

export interface CommitmentOverview {
  open: CommitmentTotals;
  overdue: CommitmentTotals;
  dueWithin7Days: number;
}

export type StatusSummary = Record<RequisitionStatus, CountAmount>;

export interface RequesterDashboard {
  role: 'REQUESTER';
  generatedAt: string;
  totals: { requisitions: number; archived: number };
  byStatus: StatusSummary;
  commitments: CommitmentOverview;
  recent: Requisition[];
  recentRejections: Array<{
    id: string;
    requisitionNumber: string;
    title: string;
    decidedAt: string | null;
    reason: string | null;
  }>;
}

export interface ApproverDashboard {
  role: 'APPROVER';
  generatedAt: string;
  approvalLimit: number;
  queue: {
    assignedToMe: CountAmount;
    overMyLimit: number;
    unassigned: CountAmount;
    oldestAssigned: Requisition[];
  };
  decisions: {
    allTime: { approved: number; rejected: number };
    last30Days: { approved: number; rejected: number };
    recent: Array<{
      id: string;
      eventType: 'APPROVED' | 'REJECTED';
      decidedAt: string;
      requisition: {
        id: string;
        requisitionNumber: string;
        title: string;
        totalAmount: number;
      };
    }>;
  };
  pipeline: {
    total: number;
    byStatus: StatusSummary;
    awaitingOrder: CountAmount;
  };
  commitments: CommitmentOverview;
}
