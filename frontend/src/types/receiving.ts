import type { Requisition, RequisitionStatus } from './requisition';
import type { UserRole } from './auth';

export interface ReceiptLine {
  id: string;
  lineItem: { id: string; lineNumber: number; itemName: string; unit: string };
  quantity: number;
  comment: string | null;
}

export interface Receipt {
  id: string;
  receivedAt: string;
  recordedAt: string;
  receivedBy: { id: string; name: string; role: UserRole };
  comment: string | null;
  lines: ReceiptLine[];
}

export type LineReceivingStatus = 'NOT_RECEIVED' | 'PARTIALLY_RECEIVED' | 'FULLY_RECEIVED';

export interface LineReceivingProgress {
  lineItemId: string;
  lineNumber: number;
  itemName: string;
  unit: string;
  orderedQuantity: number;
  receivedQuantity: number;
  outstandingQuantity: number;
  status: LineReceivingStatus;
}

export interface ReceivingHistory {
  requisitionStatus: RequisitionStatus;
  items: Receipt[];
  progress: { isFullyReceived: boolean; lines: LineReceivingProgress[] };
}

export interface ReceiveItemInput {
  lineItemId: string;
  quantity: number | string;
  comment?: string | null;
}

export interface ReceivePayload {
  items: ReceiveItemInput[];
  receivedAt?: string;
  comment?: string | null;
  idempotencyKey?: string;
}

export interface OrderPayload {
  purchaseOrderNumber?: string | null;
  expectedDeliveryDate?: string | null;
  notes?: string | null;
}

export interface ReceiveResult {
  receipt: Receipt;
  requisition: Requisition;
}

export interface DeliveryDatePayload {
  neededBy?: string | null;
  expectedDeliveryDate?: string | null;
  comment?: string | null;
}
