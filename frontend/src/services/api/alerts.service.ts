import type {
  ApiResponse,
  DismissOverdueAlertPayload,
  OverdueAlert,
  OverdueAlertPage,
  OverdueAlertsQuery,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const alertsService = {
  list(params?: OverdueAlertsQuery): Promise<ApiResponse<OverdueAlertPage>> {
    return apiClient.get<ApiResponse<OverdueAlertPage>>(
      API_ENDPOINTS.alerts.list,
      {
        params: {
          status: params?.status,
          page: params?.page,
          pageSize: params?.pageSize,
        },
      }
    );
  },

  dismiss(
    requisitionId: string,
    payload: DismissOverdueAlertPayload = {}
  ): Promise<ApiResponse<OverdueAlert>> {
    return apiClient.post<ApiResponse<OverdueAlert>>(
      API_ENDPOINTS.alerts.dismiss(requisitionId),
      payload
    );
  },
};