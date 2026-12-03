import type { ApiResponse, ApproverDashboard, RequesterDashboard } from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const dashboardService = {
  requester(): Promise<ApiResponse<RequesterDashboard>> {
    return apiClient.get(API_ENDPOINTS.dashboard.requester);
  },

  approver(): Promise<ApiResponse<ApproverDashboard>> {
    return apiClient.get(API_ENDPOINTS.dashboard.approver);
  },
};
