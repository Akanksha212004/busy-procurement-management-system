export type RequisitionStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'ORDERED'
  | 'PARTIALLY_RECEIVED'
  | 'RECEIVED'
  | 'CANCELLED';

export type RequisitionPriority = 'OVERDUE' | 'URGENT' | 'HIGH' | 'STANDARD';

export type LineItemCategory =
  | 'IT Hardware'
  | 'Peripherals'
  | 'Office Furniture'
  | 'Software'
  | 'Cloud & SaaS'
  | 'Facilities'
  | 'Office Supplies'
  | 'Professional Services';

export interface Vendor {
  id: string;
  code: string;
  name: string;
  contactEmail?: string;
  status?: 'ACTIVE' | 'INACTIVE';
}

export interface Department {
  id: string;
  code: string;
  name: string;
  budgetUtilizationPct: number;
  fiscalQuarter: string;
  allocatedBudget?: number;
  committedAmount?: number;
}

export interface RequisitionLineItem {
  id: string;
  sku: string;
  name: string;
  description?: string;
  category: LineItemCategory;
  quantity: number;
  unitPrice: number;
  receivedQuantity?: number;
}

export type TimelineStepState = 'completed' | 'current' | 'pending' | 'rejected';

export interface ApprovalTimelineStep {
  id: string;
  title: string;
  subtitle: string;
  timestamp: string;
  actorName?: string;
  state: TimelineStepState;
}

export interface RequisitionComment {
  id: string;
  authorId?: string;
  authorName: string;
  authorRole?: string;
  timestamp: string;
  body: string;
}

export interface Requisition {
  id: string;
  requisitionNumber: string;
  title: string;
  subtitle?: string;
  fiscalTag?: string;
  vendorId: string;
  vendorName: string;
  requesterId: string;
  requesterName: string;
  requesterInitials: string;
  requesterAvatarTone?: 'primary' | 'secondary' | 'tertiary' | 'error';
  departmentId: string;
  department: string;
  costCenterCode?: string;
  neededByDate: string;
  submittedDate?: string;
  createdAt: string;
  updatedAt: string;
  subtotal: number;
  estimatedTax: number;
  totalAmount: number;
  currency?: string;
  status: RequisitionStatus;
  priority: RequisitionPriority;
  justification: string;
  rejectionReason?: string;
  changesRequestedNote?: string;
  purchaseOrderId?: string;
  purchaseOrderNumber?: string;
  requiredApprovalLimit?: number;
  lineItems: RequisitionLineItem[];
  timeline: ApprovalTimelineStep[];
  comments: RequisitionComment[];
}

export interface CreateRequisitionPayload {
  title: string;
  vendorId: string;
  vendorName?: string;
  neededByDate: string;
  departmentId: string;
  justification: string;
  status: 'DRAFT' | 'PENDING_APPROVAL';
  lineItems: {
    sku: string;
    name: string;
    description?: string;
    category: LineItemCategory;
    quantity: number;
    unitPrice: number;
  }[];
  subtotal: number;
  estimatedTax: number;
  grandTotal: number;
}

export interface UpdateRequisitionPayload extends Partial<CreateRequisitionPayload> {}

export interface RequisitionFilterParams {
  search?: string;
  status?: RequisitionStatus | 'ALL';
  department?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: 'newest' | 'oldest' | 'amount-desc' | 'amount-asc' | 'needed-by';
  page?: number;
  pageSize?: number;
  mineOnly?: boolean;
}

export interface RequisitionListingSummary {
  fiscalPeriod: string;
  totalRequisitions: number;
  totalRequisitionsDelta: string;
  pendingApprovalCount: number;
  pendingApprovalValue: number;
  approvedThisMonthCount: number;
  avgSlaDaysLabel: string;
  totalCommittedAmount: number;
  budgetUtilizationLabel: string;
}

export interface RequisitionListResponse {
  items: Requisition[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary?: RequisitionListingSummary;
}

export interface ApprovalDecisionPayload {
  requisitionId: string;
  decision: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES';
  reason?: string;
}

export interface BulkApprovalPayload {
  requisitionIds: string[];
  note?: string;
}

export interface BulkApprovalResult {
  approvedIds: string[];
  skipped: {
    requisitionId: string;
    reason: string;
  }[];
}

export interface ApprovalPolicy {
  tierName: string;
  autoApproveThreshold: number;
  standardApproverLimit: number;
  executiveEscalationThreshold: number;
  slaTargetHours: number;
  updatedAt?: string;
}

export interface RequesterDashboardSummary {
  fiscalPeriod: string;
  totalRequisitions: number;
  totalRequisitionsDelta: string;
  pendingApprovals: number;
  urgentPendingCount: number;
  avgWaitDays: string;
  approvedThisMonthAmount: number;
  approvedDelta: string;
  budgetPercentage: string;
  savedDraftsCount: number;
  statusDistribution: {
    label: string;
    percentage: number;
    count: number;
    tone: 'primary' | 'tertiary' | 'secondary' | 'error';
  }[];
  recentRequests: Requisition[];
  actionItems: {
    id: string;
    requisitionId: string;
    requisitionNumber: string;
    type: 'DRAFT' | 'ACTION_NEEDED';
    title: string;
    subtitle: string;
  }[];
}

export interface ApproverDashboardSummary {
  fiscalPeriod: string;
  pendingMyApprovalCount: number;
  pendingTotalValue: number;
  approvedThisWeekCount: number;
  approvedDelta: string;
  avgApprovalHours: string;
  slaTargetHours: string;
  overdueUrgentCount: number;
  approvalLimit: number;
  approvalTierLabel: string;
}

export interface ApprovalStatistics {
  periodLabel: string;
  monthlyPoVolume: number;
  monthlySeries: { month: string; volume: number; isCurrent?: boolean }[];
  budgetUtilizationPct: number;
  committedAmount: number;
  budgetCapAmount: number;
  topCategories: { name: string; amount: number }[];
}
