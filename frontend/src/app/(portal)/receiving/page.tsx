'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type { Requisition } from '@/src/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  LoadingTableSkeleton,
  TextareaInput,
  useToast,
} from '@/src/components/ui';
import { formatDisplayDate } from '@/src/lib/dates';

const GAUGE_CIRCUMFERENCE = 138.23;

interface LineDraftState {
  quantity: string;
  comment: string;
}

function ReceivingPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const requestedId = searchParams.get('id') ?? searchParams.get('po');

  const [orderedList, setOrderedList] = useState<Requisition[]>([]);
  const [requisition, setRequisition] = useState<Requisition | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraftState>>(
    {}
  );
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const initDrafts = useCallback((req: Requisition | null) => {
    if (!req?.lineItems) {
      setLineDrafts({});
      return;
    }
    const next: Record<string, LineDraftState> = {};
    for (const item of req.lineItems) {
      next[item.id] = { quantity: '', comment: '' };
    }
    setLineDrafts(next);
    setComment('');
  }, []);

  const loadReceivingData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const listRes = await requisitionsService.list({
        status: 'ORDERED',
        archived: 'active',
        pageSize: 50,
      });
      const list = listRes.data.items;
      setOrderedList(list);

      const targetId = requestedId ?? list[0]?.id;
      if (!targetId) {
        setRequisition(null);
        initDrafts(null);
        return;
      }

      const detailRes = await requisitionsService.get(targetId);
      setRequisition(detailRes.data);
      initDrafts(detailRes.data);
    } catch (err) {
      setRequisition(null);
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [requestedId, initDrafts]);

  useEffect(() => {
    void loadReceivingData();
  }, [loadReceivingData]);

  const metrics = useMemo(() => {
    const lines = requisition?.lineItems ?? [];
    if (lines.length === 0) {
      return {
        totalOrdered: 0,
        totalPrev: 0,
        totalReceivingNow: 0,
        totalFulfilled: 0,
        activeLines: 0,
        pct: 0,
        dashOffset: GAUGE_CIRCUMFERENCE,
      };
    }

    let totalOrdered = 0;
    let totalPrev = 0;
    let totalReceivingNow = 0;
    let activeLines = 0;

    for (const item of lines) {
      const draftQty = Number(lineDrafts[item.id]?.quantity || 0);
      const validQty = Number.isFinite(draftQty) && draftQty > 0 ? draftQty : 0;
      totalOrdered += item.quantity;
      totalPrev += item.receivedQuantity;
      totalReceivingNow += validQty;
      if (validQty > 0) activeLines++;
    }

    const totalFulfilled = Math.min(totalOrdered, totalPrev + totalReceivingNow);
    const pct =
      totalOrdered > 0 ? Math.round((totalFulfilled / totalOrdered) * 100) : 0;
    const dashOffset = GAUGE_CIRCUMFERENCE - (pct / 100) * GAUGE_CIRCUMFERENCE;

    return {
      totalOrdered,
      totalPrev,
      totalReceivingNow,
      totalFulfilled,
      activeLines,
      pct,
      dashOffset,
    };
  }, [requisition, lineDrafts]);

  const setLineQty = (lineId: string, value: string) => {
    setLineDrafts((prev) => ({
      ...prev,
      [lineId]: {
        comment: prev[lineId]?.comment ?? '',
        quantity: value,
      },
    }));
  };

  const setLineComment = (lineId: string, value: string) => {
    setLineDrafts((prev) => ({
      ...prev,
      [lineId]: {
        quantity: prev[lineId]?.quantity ?? '',
        comment: value,
      },
    }));
  };

  const handlePopulateAllRemaining = () => {
    if (!requisition?.lineItems) return;
    const next: Record<string, LineDraftState> = {};
    for (const item of requisition.lineItems) {
      next[item.id] = {
        quantity:
          item.outstandingQuantity > 0 ? String(item.outstandingQuantity) : '',
        comment: lineDrafts[item.id]?.comment ?? '',
      };
    }
    setLineDrafts(next);
    showToast({ message: 'All remaining quantities populated.', tone: 'info' });
  };

  const handleRecordReceipt = async () => {
    if (!requisition?.lineItems) return;

    const items = requisition.lineItems
      .map((item) => {
        const draft = lineDrafts[item.id];
        const qtyStr = (draft?.quantity ?? '').trim();
        if (!qtyStr || Number(qtyStr) <= 0) return null;
        return {
          lineItemId: item.id,
          quantity: qtyStr,
          ...(draft?.comment.trim() ? { comment: draft.comment.trim() } : {}),
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    if (items.length === 0) {
      showToast({
        message: 'Enter a quantity for at least one line item.',
        tone: 'warning',
      });
      return;
    }

    setSubmitting(true);
    try {
      await requisitionsService.receive(requisition.id, {
        items,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
      showToast({
        message: `Receipt recorded for ${requisition.requisitionNumber}.`,
        tone: 'success',
      });
      await loadReceivingData();
    } catch (err) {
      showToast({ message: getErrorMessage(err), tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const lineItems = requisition?.lineItems ?? [];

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
          {orderedList.length > 0 && (
            <div className="relative">
              <select
                aria-label="Select Ordered Requisition"
                value={requisition?.id ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  if (nextId) {
                    router.replace(`/receiving?id=${encodeURIComponent(nextId)}`);
                  }
                }}
                className="h-10 pl-3 pr-9 rounded-xl bg-surface-container-lowest text-on-surface text-label-lg shadow-sm appearance-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {orderedList.map((req) => (
                  <option key={req.id} value={req.id}>
                    {req.purchaseOrderNumber || req.requisitionNumber} —{' '}
                    {req.vendorName}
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
            icon="refresh"
            onClick={() => void loadReceivingData()}
          >
            Refresh
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={5} />
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Ordered Requisition"
          message={error}
          endpoint="GET /requisitions?status=ORDERED"
          onRetry={() => void loadReceivingData()}
        />
      ) : !requisition ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="inventory_2"
            title="No ordered requisitions awaiting delivery"
            description="Requisitions marked as ORDERED will appear here for partial or full goods receiving."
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
          {/* Top Summary Bar */}
          <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-lg flex flex-col lg:flex-row lg:items-center justify-between gap-space-lg">
            <div className="flex flex-col gap-space-sm">
              <div className="flex flex-wrap items-center gap-space-sm">
                <span className="px-2.5 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed text-label-sm font-medium">
                  {requisition.status}
                </span>
                <span className="text-label-md text-on-surface-variant">
                  {requisition.purchaseOrderNumber
                    ? `PO: ${requisition.purchaseOrderNumber}`
                    : 'Ordered Requisition'}
                </span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-space-md gap-y-space-xs">
                <span className="text-headline-md text-on-surface">
                  {requisition.title}
                </span>
                <Link
                  href={`/requisitions/${encodeURIComponent(requisition.id)}`}
                  className="text-title-md text-primary hover:underline"
                >
                  {requisition.requisitionNumber}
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
                    {requisition.vendorName}
                  </span>
                </div>
                {requisition.expectedDeliveryDate && (
                  <div className="flex items-center gap-space-xs">
                    <Icon name="schedule" className="text-base text-tertiary" />
                    <span className="text-body-sm text-on-surface-variant">
                      Expected:
                    </span>
                    <span className="inline-flex items-center px-space-sm py-0.5 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed text-label-md">
                      {formatDisplayDate(requisition.expectedDeliveryDate)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Progress Gauge */}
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
                  Fulfillment
                </span>
                <span className="text-title-md text-on-surface tabular-nums">
                  {metrics.totalFulfilled} of {metrics.totalOrdered} units
                </span>
                <span className="text-body-sm text-on-surface-variant">
                  {lineItems.length} line items
                </span>
              </div>
            </div>
          </div>

          {/* Line Items Table */}
          <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden flex flex-col">
            <div className="px-space-lg py-space-md flex flex-wrap items-center justify-between gap-space-md">
              <div className="flex items-center gap-space-sm">
                <h2 className="text-title-lg text-on-surface">
                  Line Item Receiving
                </h2>
                <span className="px-space-sm py-0.5 rounded-full bg-surface-container text-on-surface-variant text-label-sm tabular-nums">
                  {lineItems.length} Items
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon="done_all"
                disabled={requisition.status === 'RECEIVED'}
                onClick={handlePopulateAllRemaining}
              >
                Receive All Remaining
              </Button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-low text-on-surface-variant text-label-sm uppercase">
                    <th className="px-space-lg py-space-md">Item</th>
                    <th className="px-space-md py-space-md text-right">
                      Ordered
                    </th>
                    <th className="px-space-md py-space-md text-right">
                      Received
                    </th>
                    <th className="px-space-md py-space-md text-right">
                      Outstanding
                    </th>
                    <th className="px-space-md py-space-md w-36">Receive Now</th>
                    <th className="px-space-md py-space-md">Line Note</th>
                    <th className="px-space-lg py-space-md text-right">Quick</th>
                  </tr>
                </thead>
                <tbody className="text-body-md text-on-surface">
                  {lineItems.map((item, idx) => {
                    const draft = lineDrafts[item.id] ?? {
                      quantity: '',
                      comment: '',
                    };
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
                              Line #{item.lineNumber} • {item.unit}
                            </span>
                          </div>
                        </td>
                        <td className="px-space-md py-space-md text-right tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="px-space-md py-space-md text-right tabular-nums">
                          {item.receivedQuantity}
                        </td>
                        <td className="px-space-md py-space-md text-right text-title-md tabular-nums">
                          {item.outstandingQuantity}
                        </td>
                        <td className="px-space-md py-space-md">
                          <input
                            type="number"
                            step="any"
                            min={0}
                            max={item.outstandingQuantity}
                            disabled={item.outstandingQuantity <= 0}
                            value={draft.quantity}
                            onChange={(e) =>
                              setLineQty(item.id, e.target.value)
                            }
                            placeholder="0"
                            aria-label={`Receive quantity for ${item.itemName}`}
                            className="w-24 h-9 px-space-sm rounded-lg bg-surface-container-low text-on-surface text-body-md tabular-nums focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 disabled:opacity-40"
                          />
                        </td>
                        <td className="px-space-md py-space-md">
                          <input
                            type="text"
                            disabled={item.outstandingQuantity <= 0}
                            value={draft.comment}
                            onChange={(e) =>
                              setLineComment(item.id, e.target.value)
                            }
                            placeholder="Optional note..."
                            className="w-full min-w-[160px] h-9 px-space-sm rounded-lg bg-surface-container-low text-on-surface text-body-sm focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 disabled:opacity-40"
                          />
                        </td>
                        <td className="px-space-lg py-space-md text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={item.outstandingQuantity <= 0}
                            onClick={() =>
                              setLineQty(
                                item.id,
                                String(item.outstandingQuantity)
                              )
                            }
                            className="px-space-sm py-space-xs rounded-lg bg-primary-fixed text-on-primary-fixed text-label-md hover:bg-primary hover:text-on-primary transition-colors cursor-pointer disabled:opacity-40"
                          >
                            All
                          </button>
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
                Delivery / Inspection Comment (Optional)
              </label>
              <TextareaInput
                id="receiving-notes"
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Record packing slip number, carrier tracking, or inspection notes..."
              />
            </div>
          </div>

          {/* Bottom Action Bar */}
          <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-md px-space-lg flex flex-wrap items-center justify-between gap-space-md">
            <div className="flex items-center gap-space-sm">
              <Icon name="inventory" className="text-primary text-xl" />
              <span className="text-body-md text-on-surface-variant tabular-nums">
                {metrics.totalReceivingNow > 0
                  ? `Recording ${metrics.totalReceivingNow} units across ${metrics.activeLines} line item(s)`
                  : `Enter received quantities above for ${requisition.requisitionNumber}`}
              </span>
            </div>
            <Button
              variant="primary-container"
              disabled={
                submitting ||
                requisition.status === 'RECEIVED' ||
                metrics.totalReceivingNow <= 0
              }
              onClick={() => void handleRecordReceipt()}
            >
              {submitting ? 'Recording...' : 'Record Receipt'}
            </Button>
          </div>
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