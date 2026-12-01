import type {
  AnalyticsDashboardData,
  AnalyticsDateRange,
  ApiResponse,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const analyticsService = {
  getOverview(
    dateRange: AnalyticsDateRange
  ): Promise<ApiResponse<AnalyticsDashboardData>> {
    return apiClient.get<ApiResponse<AnalyticsDashboardData>>(
      API_ENDPOINTS.analytics.overview,
      { params: { range: dateRange } }
    );
  },

  downloadReport(dateRange: AnalyticsDateRange): Promise<Blob> {
    return apiClient.downloadBlob(API_ENDPOINTS.analytics.downloadReport, {
      params: { range: dateRange },
    });
  },
};
