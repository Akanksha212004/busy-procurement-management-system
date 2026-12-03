
import type { ApiRequestConfig } from '@/src/types';
import type {
  ApiResponse,
  AuditEvent,
  BulkApprovalResult,
  DeliveryDatePayload,
  EligibleApprover,
  OrderPayload,
  ReceivePayload,
  ReceiveResult,
  ReceivingHistory,
  Requisition,
  RequisitionListQuery,
  RequisitionPage,
  RequisitionWritePayload,
} from '@/src/types';

import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

function listParams(
  query: RequisitionListQuery
): ApiRequestConfig['params'] {
  return {
    page: query.page,
    pageSize: query.pageSize,
    status: query.status,
    archived: query.archived,
    mine:
      query.mine === undefined
        ? undefined
        : String(query.mine),
    assignedToMe:
      query.assignedToMe === undefined
        ? undefined
        : String(query.assignedToMe),
    q: query.q,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
    priority: query.priority,
    department: query.department,
    vendor: query.vendor,
    requesterId: query.requesterId,
    createdFrom: query.createdFrom,
    createdTo: query.createdTo,
    neededFrom: query.neededFrom,
    neededTo: query.neededTo,
    minAmount: query.minAmount,
    maxAmount: query.maxAmount,
    overdue:
      query.overdue === undefined
        ? undefined
        : String(query.overdue),
  };
}

export const requisitionsService = {
  list(
    query: RequisitionListQuery = {}
  ): Promise<ApiResponse<RequisitionPage>> {
    return apiClient.get(API_ENDPOINTS.requisitions.list, {
      params: listParams(query),
    });
  },

  get(id: string): Promise<ApiResponse<Requisition>> {
    return apiClient.get(API_ENDPOINTS.requisitions.detail(id));
  },

  create(
    payload: RequisitionWritePayload
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.list,
      payload
    );
  },

  update(
    id: string,
    payload: RequisitionWritePayload
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.put(
      API_ENDPOINTS.requisitions.detail(id),
      payload
    );
  },

  submit(id: string): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.submit(id)
    );
  },

  archive(id: string): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.archive(id)
    );
  },

  restore(id: string): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.restore(id)
    );
  },

  eligibleApprovers(
    id: string
  ): Promise<ApiResponse<EligibleApprover[]>> {
    return apiClient.get(
      API_ENDPOINTS.requisitions.eligibleApprovers(id)
    );
  },

  assignApprover(
    id: string,
    body: { approverId: string; comment?: string }
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.assignApprover(id),
      body
    );
  },

  approve(
    id: string,
    comment?: string
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.approve(id),
      comment ? { comment } : {}
    );
  },

  reject(
    id: string,
    reason: string
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.reject(id),
      { reason }
    );
  },

  bulkApprove(
    ids: string[],
    comment?: string
  ): Promise<ApiResponse<BulkApprovalResult>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.bulkApprove,
      {
        ids,
        ...(comment ? { comment } : {}),
      }
    );
  },

  history(
    id: string
  ): Promise<ApiResponse<{ items: AuditEvent[] }>> {
    return apiClient.get(
      API_ENDPOINTS.requisitions.history(id)
    );
  },

  order(
    id: string,
    payload: OrderPayload
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.order(id),
      payload
    );
  },

  receive(
    id: string,
    payload: ReceivePayload
  ): Promise<ApiResponse<ReceiveResult>> {
    return apiClient.post(
      API_ENDPOINTS.requisitions.receive(id),
      payload
    );
  },

  receivingHistory(
    id: string
  ): Promise<ApiResponse<ReceivingHistory>> {
    return apiClient.get(
      API_ENDPOINTS.requisitions.receivingHistory(id)
    );
  },

  changeDeliveryDates(
    id: string,
    payload: DeliveryDatePayload
  ): Promise<ApiResponse<Requisition>> {
    return apiClient.patch(
      API_ENDPOINTS.requisitions.deliveryDates(id),
      payload
    );
  },
};
