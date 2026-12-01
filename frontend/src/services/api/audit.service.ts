import type {
  ApiResponse,
  AuditFilterParams,
  AuditListResponse,
  AuditSummary,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const auditService = {
  list(params?: AuditFilterParams): Promise<ApiResponse<AuditListResponse>> {
    return apiClient.get<ApiResponse<AuditListResponse>>(
      API_ENDPOINTS.audit.list,
      {
        params: {
          search: params?.search,
          action:
            params?.action && params.action !== 'ALL'
              ? params.action
              : undefined,
          entityType:
            params?.entityType && params.entityType !== 'ALL'
              ? params.entityType
              : undefined,
          dateFrom: params?.dateFrom,
          dateTo: params?.dateTo,
          page: params?.page,
          pageSize: params?.pageSize,
        },
      }
    );
  },

  getSummary(): Promise<ApiResponse<AuditSummary>> {
    return apiClient.get<ApiResponse<AuditSummary>>(API_ENDPOINTS.audit.summary);
  },

  exportCsv(params?: AuditFilterParams): Promise<Blob> {
    return apiClient.downloadBlob(API_ENDPOINTS.audit.exportCsv, {
      params: {
        search: params?.search,
        action:
          params?.action && params.action !== 'ALL' ? params.action : undefined,
        entityType:
          params?.entityType && params.entityType !== 'ALL'
            ? params.entityType
            : undefined,
        dateFrom: params?.dateFrom,
        dateTo: params?.dateTo,
      },
    });
  },
};
