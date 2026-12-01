import type { UserRole } from './auth';

export type AuditActionType =
  | 'REQUISITION_CREATED'
  | 'REQUISITION_UPDATED'
  | 'REQUISITION_SUBMITTED'
  | 'REQUISITION_APPROVED'
  | 'REQUISITION_REJECTED'
  | 'CHANGES_REQUESTED'
  | 'REQUISITION_CANCELLED'
  | 'BULK_APPROVED'
  | 'RECEIPT_RECORDED'
  | 'RECEIVING_COMPLETED'
  | 'ALERT_ACKNOWLEDGED'
  | 'POLICY_UPDATED'
  | 'USER_LOGIN'
  | 'PROFILE_UPDATED';

export type AuditEntityType =
  | 'REQUISITION'
  | 'PURCHASE_ORDER'
  | 'ALERT'
  | 'POLICY'
  | 'USER';

export interface AuditEvent {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  action: AuditActionType;
  entityType: AuditEntityType;
  entityId: string;
  entityReference: string;
  summary: string;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

export interface AuditSummary {
  totalEvents: number;
  approvalsCount: number;
  rejectionsCount: number;
  receivingEventsCount: number;
}

export interface AuditFilterParams {
  search?: string;
  action?: AuditActionType | 'ALL';
  entityType?: AuditEntityType | 'ALL';
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditListResponse {
  items: AuditEvent[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AuditSummary;
}
