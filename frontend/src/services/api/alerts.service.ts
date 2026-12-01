import type {
  AcknowledgeAlertPayload,
  AlertFilterParams,
  AlertsListResponse,
  AlertsSummary,
  ApiResponse,
  OverdueAlert,
  SendReminderPayload,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const alertsService = {
  list(params?: AlertFilterParams): Promise<ApiResponse<AlertsListResponse>> {
    return apiClient.get<ApiResponse<AlertsListResponse>>(
      API_ENDPOINTS.alerts.list,
      {
        params: {
          search: params?.search,
          severity:
            params?.severity && params.severity !== 'ALL'
              ? params.severity
              : undefined,
          category:
            params?.category && params.category !== 'ALL'
              ? params.category
              : undefined,
          status:
            params?.status && params.status !== 'ALL'
              ? params.status
              : undefined,
          page: params?.page,
          pageSize: params?.pageSize,
        },
      }
    );
  },

  getSummary(): Promise<ApiResponse<AlertsSummary>> {
    return apiClient.get<ApiResponse<AlertsSummary>>(
      API_ENDPOINTS.alerts.summary
    );
  },

  acknowledge(
    id: string,
    payload?: AcknowledgeAlertPayload
  ): Promise<ApiResponse<OverdueAlert>> {
    return apiClient.post<ApiResponse<OverdueAlert>>(
      API_ENDPOINTS.alerts.acknowledge(id),
      payload
    );
  },

  sendReminder(
    id: string,
    payload?: SendReminderPayload
  ): Promise<ApiResponse<{ sent: boolean; sentAt: string }>> {
    return apiClient.post<ApiResponse<{ sent: boolean; sentAt: string }>>(
      API_ENDPOINTS.alerts.remind(id),
      payload
    );
  },

  exportCsv(params?: AlertFilterParams): Promise<Blob> {
    return apiClient.downloadBlob(API_ENDPOINTS.alerts.exportCsv, {
      params: {
        search: params?.search,
        severity:
          params?.severity && params.severity !== 'ALL'
            ? params.severity
            : undefined,
        category:
          params?.category && params.category !== 'ALL'
            ? params.category
            : undefined,
        status:
          params?.status && params.status !== 'ALL' ? params.status : undefined,
      },
    });
  },
};
