'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getErrorMessage, receivingService } from '@/src/services/api';
import type {
  ItemCondition,
  PurchaseOrder,
  PurchaseOrderSummaryItem,
  ReceiptLineEntry,
} from '@/src/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  LoadingTableSkeleton,
  PurchaseOrderStatusBadge,
  TextareaInput,
  useToast,
} from '@/src/components/ui';
import { formatDateTime } from '@/src/lib/dates';
import { triggerFileDownload } from '@/src/lib/csv';

const GAUGE_CIRCUMFERENCE = 138.23;

interface LineDraftState {
  receiveNowQty: number;
  condition: ItemCondition;
}

function ReceivingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const requestedPoId = searchParams.get('po');

  const [poList, setPoList] = useState<PurchaseOrderSummaryItem[]>([]);
  const [purchaseOrder, setPurchaseOrder] = useState<PurchaseOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraftState>>(
    {}
  );
  const [notes, setNotes] = useState('');
  const [submittingType, setSubmittingType] = useState<
    'PARTIAL' | 'COMPLETE' | null
  >(null);
  const [exporting, setExporting] = useState(false);

  const initDraftsFromPo = useCallback((po: PurchaseOrder | null) => {
    if (!po) {
      setLineDrafts({});
      return;
    }
    const next: Record<string, LineDraftState> = {};
    for (const item of po.lineItems) {
      next[item.id] = { receiveNowQty: 0, condition: 'GOOD' };
    }
    setLineDrafts(next);
    setNotes('');
  }, []);

  const loadReceivingData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, poRes] = await Promise.all([
        receivingService.listPurchaseOrders().catch(() => null),
        requestedPoId
          ? receivingService.getPurchaseOrderById(requestedPoId)
          : receivingService.getActivePurchaseOrder(),
      ]);
      if (listRes) {
        setPoList(listRes.data);
      }
      setPurchaseOrder(poRes.data);
      initDraftsFromPo(poRes.data);
    } catch (err) {
      setPurchaseOrder(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [requestedPoId, initDraftsFromPo]);

  useEffect(() => {
    void loadReceivingData();
  }, [loadReceivingData]);

  const metrics = useMemo(() => {
    if (!purchaseOrder) {
      return {
        totalOrdered: 0,
        totalPrev: 0,
        totalReceivingNow: 0,
        totalFulfilled: 0,
        activeLines: 0,
        pct: 0,
        dashOffset: GAUGE_CIRCUMFERENCE,
        allRemainingCovered: false,
      };
    }

    let totalOrdered = 0;
    let totalPrev = 0;
    let totalReceivingNow = 0;
    let activeLines = 0;
    let totalRemaining = 0;

    for (const item of purchaseOrder.lineItems) {
      const draft = lineDrafts[item.id];
      const receiveNow = draft?.receiveNowQty ?? 0;
      totalOrdered += item.orderedQty;
      totalPrev += item.previouslyReceivedQty;
      totalRemaining += item.remainingQty;
      totalReceivingNow += receiveNow;
      if (receiveNow > 0) activeLines++;
    }

    const totalFulfilled = totalPrev + totalReceivingNow;
    const pct =
      totalOrdered > 0 ? Math.round((totalFulfilled / totalOrdered) * 100) : 0;
    const dashOffset =
      GAUGE_CIRCUMFERENCE - (pct / 100) * GAUGE_CIRCUMFERENCE;

    return {
      totalOrdered,
      totalPrev,
      totalReceivingNow,
      totalFulfilled,
      activeLines,
      pct,
      dashOffset,
      allRemainingCovered:
        totalRemaining > 0 && totalReceivingNow >= totalRemaining,
    };
  }, [purchaseOrder, lineDrafts]);

  const setLineQty = (lineId: string, rawValue: number, maxQty: number) => {
    const safeVal = Number.isFinite(rawValue)
      ? Math.max(0, Math.min(maxQty, Math.floor(rawValue)))
      : 0;
    setLineDrafts((prev) => ({
      ...prev,
      [lineId]: {
        condition: prev[lineId]?.condition ?? 'GOOD',
        receiveNowQty: safeVal,
      },
    }));
  };

  const setLineCondition = (lineId: string, condition: ItemCondition) => {
    setLineDrafts((prev) => ({
      ...prev,
      [lineId]: {
        receiveNowQty: prev[lineId]?.receiveNowQty ?? 0,
        condition,
      },
    }));
  };

  const handlePopulateAllRemaining = () => {
    if (!purchaseOrder) return;
    const next: Record<string, LineDraftState> = {};
    for (const item of purchaseOrder.lineItems) {
      next[item.id] = {
        receiveNowQty: item.remainingQty,
        condition: lineDrafts[item.id]?.condition ?? 'GOOD',
      };
    }
    setLineDrafts(next);
    showToast({
      message: 'All remaining quantities populated.',
      tone: 'info',
    });
  };

  const handleRecordReceipt = async (receiptType: 'PARTIAL' | 'COMPLETE') => {
    if (!purchaseOrder) return;

    const entries: ReceiptLineEntry[] = purchaseOrder.lineItems
      .map((item) => {
        const draft = lineDrafts[item.id];
        const qty =
          receiptType === 'COMPLETE' && metrics.totalReceivingNow === 0
            ? item.remainingQty
            : draft?.receiveNowQty ?? 0;
        return {
          lineItemId: item.id,
          sku: item.sku,
          receiveNowQty: qty,
          condition: draft?.condition ?? 'GOOD',
        };
      })
      .filter((entry) => entry.receiveNowQty > 0);

    if (entries.length === 0) {
      showToast({
        message: 'Enter at least one received quantity before submitting.',
        tone: 'warning',
      });
      return;
    }

    setSubmittingType(receiptType);
    try {
      const response = await receivingService.recordReceipt({
        purchaseOrderId: purchaseOrder.id,
        receiptType,
        entries,
        notes: notes.trim() || undefined,
      });
      setPurchaseOrder(response.data.purchaseOrder);
      initDraftsFromPo(response.data.purchaseOrder);
      showToast({
        message:
          receiptType === 'COMPLETE'
            ? `Goods receiving completed for ${purchaseOrder.poNumber}.`
            : `Partial receipt recorded for ${purchaseOrder.poNumber}.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setSubmittingType(null);
    }
  };

  const handleExportLog = async () => {
    setExporting(true);
    try {
      const blob = await receivingService.exportLog(purchaseOrder?.id);
      triggerFileDownload(
        blob,
        `receiving-log-${purchaseOrder?.poNumber ?? 'all'}-${new Date().toISOString().slice(0, 10)}.csv`
      );
      showToast({ message: 'Receiving log CSV downloaded.', tone: 'success' });
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <span className="text-label-sm uppercase text-on-surface-variant tracking-wider">
            Warehouse &amp; Fulfillment
          </span>
          <h1 className="text-headline-lg text-on-surface">Goods Receiving</h1>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          {poList.length > 0 && (
            <div className="relative">
              <select
                aria-label="Select Purchase Order"
                value={purchaseOrder?.id ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (nextId) {
                    router.replace(`/receiving?po=${encodeURIComponent(nextId)}`);
                  }
                }}
                className="h-10 pl-3 pr-9 rounded-xl bg-surface-container-lowest text-on-surface text-label-lg shadow-sm appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {poList.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.poNumber} — {po.vendorName}
                  </option>
                ))}
              </select>
              <Icon
                name="expand_more"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
              />
            </div>
          )}
          <Button
            variant="surface"
            icon="download"
            disabled={exporting}
            onClick={() => void handleExportLog()}
          >
            {exporting ? 'Exporting...' : 'Export Receiving Log'}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={5} />
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Purchase Order for Receiving"
          message={error}
          endpoint={
            requestedPoId
              ? `GET /receiving/purchase-orders/${requestedPoId}`
              : 'GET /receiving/purchase-orders/active'
          }
          onRetry={() => void loadReceivingData()}
        />
      ) : !purchaseOrder ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="inventory_2"
            title="No purchase orders awaiting delivery"
            description="Approved requisitions converted into purchase orders will appear here for partial or full goods receiving."
            action={
              <Link
                href="/requisitions"
                className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
              >
                View Requisitions
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {/* Top Summary Bar: Active Purchase Order */}
          <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col lg:flex-row lg:items-center justify-between gap-space-lg relative overflow-hidden">
            <div className="flex flex-col gap-space-sm">
              <div className="flex flex-wrap items-center gap-space-sm">
                <PurchaseOrderStatusBadge status={purchaseOrder.status} />
                <span className="text-label-md text-on-surface-variant">
                  Active Purchase Order
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-space-md gap-y-space-xs">
                <span className="text-headline-md text-on-surface">
                  {purchaseOrder.poNumber}
                </span>
                <span className="text-body-md text-on-surface-variant">—</span>
                <Link
                  href={`/requisitions/${encodeURIComponent(purchaseOrder.requisitionId)}`}
                  className="text-title-md text-primary hover:underline"
                >
                  {purchaseOrder.requisitionNumber}
                </Link>
              </div>
              <div className="flex flex-wrap items-center gap-x-space-xl gap-y-space-xs pt-space-xs">
                <div className="flex items-center gap-space-xs">
                  <Icon
                    name="storefront"
                    className="text-base text-on-surface-variant"
                  />
                  <span className="text-body-sm text-on-surface-variant">
                    Vendor:
                  </span>
                  <span className="text-title-md text-on-surface">
                    {purchaseOrder.vendorName}
                  </span>
                </div>
                <div className="flex items-center gap-space-xs">
                  <Icon name="schedule" className="text-base text-tertiary" />
                  <span className="text-body-sm text-on-surface-variant">
                    Expected:
                  </span>
                  <span className="inline-flex items-center px-space-sm py-0.5 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed text-label-md">
                    {purchaseOrder.expectedDeliveryLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* Live Receiving Progress Gauge */}
            <div className="flex items-center gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md shrink-0">
              <div className="relative w-14 h-14 flex items-center justify-center">
                <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56">
                  <circle
                    className="text-surface-container-high"
                    cx="28"
                    cy="28"
                    fill="none"
                    r="22"
                    stroke="currentColor"
                    strokeWidth="5"
                  />
                  <circle
                    className="text-primary transition-all duration-300"
                    cx="28"
                    cy="28"
                    fill="none"
                    r="22"
                    stroke="currentColor"
                    strokeDasharray={GAUGE_CIRCUMFERENCE}
                    strokeDashoffset={metrics.dashOffset.toFixed(2)}
                    strokeLinecap="round"
                    strokeWidth="5"
                  />
                </svg>
                <span className="absolute text-label-md text-on-surface tabular-nums">
                  {metrics.pct}%
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-label-sm uppercase text-on-surface-variant">
                  PO Fulfillment
                </span>
                <span className="text-title-md text-on-surface tabular-nums">
                  {metrics.totalFulfilled} of {metrics.totalOrdered} units
                </span>
                <span className="text-body-sm text-on-surface-variant">
                  {purchaseOrder.lineItems.length} line items
                </span>
              </div>
            </div>
          </div>

          {/* Line Item Receiving Table Card */}
          <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
            <div className="px-space-lg py-space-md flex flex-wrap items-center justify-between gap-space-md bg-surface-container-lowest">
              <div className="flex items-center gap-space-sm">
                <h2 className="text-title-lg text-on-surface">
                  Line Item Receiving
                </h2>
                <span className="px-space-sm py-0.5 rounded-full bg-surface-container text-on-surface-variant text-label-sm tabular-nums">
                  {purchaseOrder.lineItems.length} Items
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon="done_all"
                disabled={purchaseOrder.status === 'COMPLETED'}
                onClick={handlePopulateAllRemaining}
              >
                Receive All Remaining
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-low text-on-surface-variant text-label-sm uppercase">
                    <th className="px-space-lg py-space-md">Item / SKU</th>
                    <th className="px-space-md py-space-md text-right">
                      Ordered Qty
                    </th>
                    <th className="px-space-md py-space-md text-right">
                      Previously Received
                    </th>
                    <th className="px-space-md py-space-md text-right">
                      Remaining Qty
                    </th>
                    <th className="px-space-md py-space-md w-36">Receive Now</th>
                    <th className="px-space-md py-space-md w-40">
                      Condition / Status
                    </th>
                    <th className="px-space-lg py-space-md text-right">
                      Quick Action
                    </th>
                  </tr>
                </thead>
                <tbody className="text-body-md text-on-surface">
                  {purchaseOrder.lineItems.map((item, idx) => {
                    const draft = lineDrafts[item.id] ?? {
                      receiveNowQty: 0,
                      condition: 'GOOD' as ItemCondition,
                    };
                    const isDamaged = draft.condition === 'DAMAGED';

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-surface-container-low/60 transition-colors ${
                          idx % 2 === 1 ? 'bg-surface-container-low/30' : ''
                        }`}
                      >
                        <td className="px-space-lg py-space-md">
                          <div className="flex flex-col">
                            <span className="text-title-md text-on-surface">
                              {item.itemName}
                            </span>
                            <span className="text-label-md text-on-surface-variant">
                              SKU: {item.sku}
                            </span>
                          </div>
                        </td>
                        <td className="px-space-md py-space-md text-right tabular-nums">
                          {item.orderedQty}
                        </td>
                        <td className="px-space-md py-space-md text-right">
                          <span
                            className={`inline-flex items-center px-space-sm py-0.5 rounded-lg text-label-md tabular-nums ${
                              item.previouslyReceivedQty > 0
                                ? 'bg-secondary-container text-on-secondary-container'
                                : 'bg-surface-container text-on-surface-variant'
                            }`}
                          >
                            {item.previouslyReceivedQty} of {item.orderedQty}
                          </span>
                        </td>
                        <td className="px-space-md py-space-md text-right text-title-md text-on-surface tabular-nums">
                          {item.remainingQty}
                        </td>
                        <td className="px-space-md py-space-md">
                          <input
                            type="number"
                            min={0}
                            max={item.remainingQty}
                            disabled={item.remainingQty === 0}
                            value={draft.receiveNowQty}
                            onChange={(e) =>
                              setLineQty(
                                item.id,
                                Number(e.target.value),
                                item.remainingQty
                              )
                            }
                            aria-label={`Receive now quantity for ${item.itemName}`}
                            className="w-24 h-9 px-space-sm rounded-lg bg-surface-container-low text-on-surface text-body-md tabular-nums focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 transition-all disabled:opacity-40"
                          />
                        </td>
                        <td className="px-space-md py-space-md">
                          <select
                            aria-label={`Condition for ${item.itemName}`}
                            disabled={item.remainingQty === 0}
                            value={draft.condition}
                            onChange={(e) =>
                              setLineCondition(
                                item.id,
                                e.target.value as ItemCondition
                              )
                            }
                            className={`w-32 h-9 px-space-sm rounded-lg text-label-lg focus:outline-none transition-all cursor-pointer disabled:opacity-40 ${
                              isDamaged
                                ? 'bg-error-container text-on-error-container'
                                : 'bg-surface-container-low text-on-surface'
                            }`}
                          >
                            <option value="GOOD">Good</option>
                            <option value="DAMAGED">Damaged</option>
                          </select>
                        </td>
                        <td className="px-space-lg py-space-md text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-space-xs">
                            <button
                              type="button"
                              disabled={item.remainingQty === 0}
                              onClick={() =>
                                setLineQty(
                                  item.id,
                                  item.remainingQty,
                                  item.remainingQty
                                )
                              }
                              className="px-space-sm py-space-xs rounded-lg bg-primary-fixed text-on-primary-fixed text-label-md hover:bg-primary hover:text-on-primary transition-colors cursor-pointer disabled:opacity-40"
                            >
                              Receive All
                            </button>
                            <button
                              type="button"
                              disabled={item.remainingQty === 0}
                              onClick={() =>
                                setLineQty(
                                  item.id,
                                  Math.max(1, Math.floor(item.remainingQty / 2)),
                                  item.remainingQty
                                )
                              }
                              className="px-space-sm py-space-xs rounded-lg bg-surface-container text-on-surface-variant text-label-md hover:bg-surface-container-high transition-colors cursor-pointer disabled:opacity-40"
                            >
                              Partial
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-space-lg border-t border-surface-container">
              <label
                htmlFor="receiving-notes"
                className="block text-label-md text-on-surface mb-space-xs"
              >
                Delivery / Inspection Notes (Optional)
              </label>
              <TextareaInput
                id="receiving-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Record packing slip number, carrier tracking, or damaged-item details..."
              />
            </div>
          </div>

          {/* Bottom Action Bar */}
          <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-md px-space-lg flex flex-wrap items-center justify-between gap-space-md">
            <div className="flex items-center gap-space-sm">
              <Icon name="inventory" className="text-primary text-xl" />
              {metrics.totalReceivingNow > 0 ? (
                <span className="text-body-md text-on-surface-variant tabular-nums">
                  Receiving{' '}
                  <strong className="text-on-surface">
                    {metrics.totalReceivingNow} units
                  </strong>{' '}
                  across{' '}
                  <strong className="text-on-surface">
                    {metrics.activeLines} line{' '}
                    {metrics.activeLines === 1 ? 'item' : 'items'}
                  </strong>
                </span>
              ) : (
                <span className="text-body-md text-on-surface-variant">
                  Enter quantities above to record receipt for{' '}
                  <strong className="text-on-surface">
                    {purchaseOrder.poNumber}
                  </strong>
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-space-sm">
              <Button
                variant="subtle"
                disabled={
                  submittingType !== null ||
                  purchaseOrder.status === 'COMPLETED' ||
                  metrics.totalReceivingNow === 0
                }
                onClick={() => void handleRecordReceipt('PARTIAL')}
              >
                {submittingType === 'PARTIAL'
                  ? 'Recording...'
                  : 'Record Partial Receipt'}
              </Button>
              <Button
                variant="primary-container"
                disabled={
                  submittingType !== null ||
                  purchaseOrder.status === 'COMPLETED'
                }
                onClick={() => void handleRecordReceipt('COMPLETE')}
              >
                {submittingType === 'COMPLETE'
                  ? 'Completing...'
                  : 'Complete Receiving'}
              </Button>
            </div>
          </div>

          {/* Receipt History Log (if provided by backend) */}
          {purchaseOrder.receiptHistory &&
            purchaseOrder.receiptHistory.length > 0 && (
              <section className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col gap-space-md">
                <h2 className="text-title-lg text-on-surface">
                  Previous Receipts
                </h2>
                <div className="divide-y divide-surface-container">
                  {purchaseOrder.receiptHistory.map((rec) => (
                    <div
                      key={rec.id}
                      className="py-space-sm flex flex-wrap items-center justify-between gap-space-md"
                    >
                      <div>
                        <p className="text-title-md text-on-surface">
                          {rec.receiptType === 'COMPLETE'
                            ? 'Complete Receipt'
                            : 'Partial Receipt'}{' '}
                          — {rec.totalUnitsReceived} units received
                          {rec.damagedUnitsCount > 0
                            ? ` (${rec.damagedUnitsCount} damaged)`
                            : ''}
                        </p>
                        <p className="text-body-sm text-on-surface-variant">
                          Recorded by {rec.recordedByName}
                          {rec.notes ? ` • ${rec.notes}` : ''}
                        </p>
                      </div>
                      <span className="text-label-sm text-outline">
                        {formatDateTime(rec.recordedAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
        </>
      )}
    </div>
  );
}

export default function ReceivingPage() {
  return (
    <Suspense fallback={<LoadingTableSkeleton rows={5} />}>
      <ReceivingPageContent />
    </Suspense>
  );
}
