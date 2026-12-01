import type {
  ApiResponse,
  ApprovalDecisionPayload,
  ApprovalPolicy,
  ApprovalStatistics,
  ApproverDashboardSummary,
  BulkApprovalPayload,
  BulkApprovalResult,
  CreateRequisitionPayload,
  Department,
  RequesterDashboardSummary,
  Requisition,
  RequisitionComment,
  RequisitionFilterParams,
  RequisitionListResponse,
  UpdateRequisitionPayload,
  Vendor,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const requisitionsService = {
  list(
    params?: RequisitionFilterParams
  ): Promise<ApiResponse<RequisitionListResponse>> {
    return apiClient.get<ApiResponse<RequisitionListResponse>>(
      API_ENDPOINTS.requisitions.list,
      {
        params: {
          search: params?.search,
          status:
            params?.status && params.status !== 'ALL'
              ? params.status
              : undefined,
          department:
            params?.department && params.department !== 'ALL'
              ? params.department
              : undefined,
          dateFrom: params?.dateFrom,
          dateTo: params?.dateTo,
          sortBy: params?.sortBy,
          page: params?.page,
          pageSize: params?.pageSize,
          mineOnly: params?.mineOnly,
        },
      }
    );
  },

  getById(id: string): Promise<ApiResponse<Requisition>> {
    return apiClient.get<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.detail(id)
    );
  },

  create(payload: CreateRequisitionPayload): Promise<ApiResponse<Requisition>> {
    return apiClient.post<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.create,
      payload
    );
  },

  update(
    id: string,
    payload: UpdateRequisitionPayload
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.patch<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.update(id),
      payload
    );
  },

  saveDraft(
    payload: CreateRequisitionPayload
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.saveDraft,
      payload
    );
  },

  submitDraft(id: string): Promise<ApiResponse<Requisition>> {
    return apiClient.post<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.submit(id)
    );
  },

  cancel(id: string, reason?: string): Promise<ApiResponse<Requisition>> {
    return apiClient.post<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.cancel(id),
      { reason }
    );
  },

  approve(
    id: string,
    payload?: Omit<ApprovalDecisionPayload, 'requisitionId' | 'decision'>
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.approve(id),
      payload
    );
  },

  reject(id: string, reason: string): Promise<ApiResponse<Requisition>> {
    return apiClient.post<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.reject(id),
      { reason }
    );
  },

  requestChanges(
    id: string,
    reason: string
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post<ApiResponse<Requisition>>(
      API_ENDPOINTS.requisitions.requestChanges(id),
      { reason }
    );
  },

  batchApprove(
    payload: BulkApprovalPayload
  ): Promise<ApiResponse<BulkApprovalResult>> {
    return apiClient.post<ApiResponse<BulkApprovalResult>>(
      API_ENDPOINTS.requisitions.batchApprove,
      payload
    );
  },

  addComment(
    id: string,
    body: string
  ): Promise<ApiResponse<RequisitionComment>> {
    return apiClient.post<ApiResponse<RequisitionComment>>(
      API_ENDPOINTS.requisitions.comments(id),
      { body }
    );
  },

  exportCsv(params?: RequisitionFilterParams): Promise<Blob> {
    return apiClient.downloadBlob(API_ENDPOINTS.requisitions.exportCsv, {
      params: {
        search: params?.search,
        status:
          params?.status && params.status !== 'ALL' ? params.status : undefined,
        department:
          params?.department && params.department !== 'ALL'
            ? params.department
            : undefined,
        dateFrom: params?.dateFrom,
        dateTo: params?.dateTo,
        sortBy: params?.sortBy,
        mineOnly: params?.mineOnly,
      },
    });
  },

  listVendors(): Promise<ApiResponse<Vendor[]>> {
    return apiClient.get<ApiResponse<Vendor[]>>(API_ENDPOINTS.reference.vendors);
  },

  listDepartments(): Promise<ApiResponse<Department[]>> {
    return apiClient.get<ApiResponse<Department[]>>(
      API_ENDPOINTS.reference.departments
    );
  },

  getRequesterSummary(): Promise<ApiResponse<RequesterDashboardSummary>> {
    return apiClient.get<ApiResponse<RequesterDashboardSummary>>(
      API_ENDPOINTS.requisitions.requesterSummary
    );
  },

  getApproverSummary(): Promise<ApiResponse<ApproverDashboardSummary>> {
    return apiClient.get<ApiResponse<ApproverDashboardSummary>>(
      API_ENDPOINTS.requisitions.approverSummary
    );
  },

  getApproverQueue(filter?: 'all' | 'urgent' | 'high'): Promise<ApiResponse<Requisition[]>> {
    return apiClient.get<ApiResponse<Requisition[]>>(
      API_ENDPOINTS.requisitions.approverQueue,
      { params: { filter } }
    );
  },

  getApprovalStatistics(): Promise<ApiResponse<ApprovalStatistics>> {
    return apiClient.get<ApiResponse<ApprovalStatistics>>(
      API_ENDPOINTS.requisitions.approvalStats
    );
  },

  getApprovalPolicy(): Promise<ApiResponse<ApprovalPolicy>> {
    return apiClient.get<ApiResponse<ApprovalPolicy>>(
      API_ENDPOINTS.requisitions.approvalPolicy
    );
  },

  updateApprovalPolicy(
    payload: ApprovalPolicy
  ): Promise<ApiResponse<ApprovalPolicy>> {
    return apiClient.put<ApiResponse<ApprovalPolicy>>(
      API_ENDPOINTS.requisitions.approvalPolicy,
      payload
    );
  },
};
