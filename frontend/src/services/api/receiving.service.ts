import type {
  ApiResponse,
  PurchaseOrder,
  PurchaseOrderSummaryItem,
  ReceiptRecord,
  RecordReceiptPayload,
} from '@/src/types';
import { apiClient } from './client';
import { API_ENDPOINTS } from './config';

export const receivingService = {
  listPurchaseOrders(
    status?: string
  ): Promise<ApiResponse<PurchaseOrderSummaryItem[]>> {
    return apiClient.get<ApiResponse<PurchaseOrderSummaryItem[]>>(
      API_ENDPOINTS.receiving.listPurchaseOrders,
      { params: { status } }
    );
  },

  getActivePurchaseOrder(): Promise<ApiResponse<PurchaseOrder | null>> {
    return apiClient.get<ApiResponse<PurchaseOrder | null>>(
      API_ENDPOINTS.receiving.activePurchaseOrder
    );
  },

  getPurchaseOrderById(id: string): Promise<ApiResponse<PurchaseOrder>> {
    return apiClient.get<ApiResponse<PurchaseOrder>>(
      API_ENDPOINTS.receiving.purchaseOrderById(id)
    );
  },

  recordReceipt(
    payload: RecordReceiptPayload
  ): Promise<ApiResponse<{ receipt: ReceiptRecord; purchaseOrder: PurchaseOrder }>> {
    return apiClient.post<
      ApiResponse<{ receipt: ReceiptRecord; purchaseOrder: PurchaseOrder }>
    >(API_ENDPOINTS.receiving.recordReceipt(payload.purchaseOrderId), payload);
  },

  exportLog(purchaseOrderId?: string): Promise<Blob> {
    return apiClient.downloadBlob(API_ENDPOINTS.receiving.exportLog, {
      params: { purchaseOrderId },
    });
  },
};
