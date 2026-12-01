export type ItemCondition = 'GOOD' | 'DAMAGED';

export type PurchaseOrderStatus =
  | 'AWAITING_DELIVERY'
  | 'PARTIALLY_RECEIVED'
  | 'COMPLETED';

export interface ReceivingLineItem {
  id: string;
  sku: string;
  itemName: string;
  orderedQty: number;
  previouslyReceivedQty: number;
  remainingQty: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  requisitionId: string;
  requisitionNumber: string;
  vendorName: string;
  expectedDeliveryDate: string;
  expectedDeliveryLabel: string;
  status: PurchaseOrderStatus;
  lineItems: ReceivingLineItem[];
  receiptHistory?: ReceiptRecord[];
}

export interface PurchaseOrderSummaryItem {
  id: string;
  poNumber: string;
  requisitionNumber: string;
  vendorName: string;
  expectedDeliveryLabel: string;
  status: PurchaseOrderStatus;
  totalOrderedUnits: number;
  totalReceivedUnits: number;
}

export interface ReceiptLineEntry {
  lineItemId: string;
  sku: string;
  receiveNowQty: number;
  condition: ItemCondition;
  damageNotes?: string;
}

export interface RecordReceiptPayload {
  purchaseOrderId: string;
  receiptType: 'PARTIAL' | 'COMPLETE';
  entries: ReceiptLineEntry[];
  notes?: string;
}

export interface ReceiptRecord {
  id: string;
  purchaseOrderId: string;
  recordedAt: string;
  recordedByName: string;
  receiptType: 'PARTIAL' | 'COMPLETE';
  totalUnitsReceived: number;
  damagedUnitsCount: number;
  notes?: string;
}
