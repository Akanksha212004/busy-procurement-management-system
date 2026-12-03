import type {
  ApiResponse,
  OpenCommitmentExportQuery,
  OverdueCommitmentsPage,
  SpendResult,
  StatusDistribution,
  TrendsResult,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const analyticsService = {
  trends(weeks = 8): Promise<ApiResponse<TrendsResult>> {
    return apiClient.get(API_ENDPOINTS.analytics.trends, { params: { weeks } });
  },

  statusDistribution(
    archived: 'active' | 'archived' | 'all' = 'active'
  ): Promise<ApiResponse<StatusDistribution>> {
    return apiClient.get(API_ENDPOINTS.analytics.statusDistribution, {
      params: { archived },
    });
  },

  spend(weeks = 8, top = 8): Promise<ApiResponse<SpendResult>> {
    return apiClient.get(API_ENDPOINTS.analytics.spend, { params: { weeks, top } });
  },

  overdueCommitments(page = 1, pageSize = 10): Promise<ApiResponse<OverdueCommitmentsPage>> {
    return apiClient.get(API_ENDPOINTS.analytics.overdueCommitments, {
      params: { page, pageSize },
    });
  },

  exportOpenCommitments(query: OpenCommitmentExportQuery = {}): Promise<Blob> {
    return apiClient.downloadBlob(API_ENDPOINTS.commitments.exportOpen, {
      params: {
        overdue: query.overdue === undefined ? undefined : String(query.overdue),
        vendor: query.vendor,
        department: query.department,
        priority: query.priority,
      },
    });
  },
};
