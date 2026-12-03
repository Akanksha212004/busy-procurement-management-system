'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getErrorMessage, requisitionsService } from '@/src/services/api';
import type { AuditEvent, Requisition } from '@/src/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  LoadingTableSkeleton,
  Modal,
  RoleBadge,
} from '@/src/components/ui';
import { formatDateTime } from '@/src/lib/dates';

const EVENT_LABELS: Record<string, string> = {
  CREATED: 'Requisition Created',
  EDITED: 'Requisition Edited',
  SUBMITTED: 'Requisition Submitted',
  APPROVER_ASSIGNED: 'Approver Assigned',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  ORDERED: 'Marked as Ordered',
  PARTIALLY_RECEIVED: 'Partially Received',
  RECEIVED: 'Fully Received',
  DELIVERY_DATE_CHANGED: 'Delivery Date Changed',
  ALERT_DISMISSED: 'Overdue Alert Dismissed',
};

export default function AuditHistoryPage() {
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [selectedReqId, setSelectedReqId] = useState<string>('');
  const [events, setEvents] = useState<AuditEvent[]>([]);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);

  const loadRequisitions = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await requisitionsService.list({
        archived: 'all',
        pageSize: 50,
      });
      const items = res.data.items;
      setRequisitions(items);
      if (items.length > 0 && !selectedReqId) {
        setSelectedReqId(items[0].id);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoadingList(false);
    }
  }, [selectedReqId]);

  const loadHistory = useCallback(async (reqId: string) => {
    if (!reqId) {
      setEvents([]);
      return;
    }
    setLoadingHistory(true);
    setError(null);
    try {
      const res = await requisitionsService.history(reqId);
      setEvents(res.data.items);
    } catch (err) {
      setEvents([]);
      setError(getErrorMessage(err));
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadRequisitions();
  }, [loadRequisitions]);

  useEffect(() => {
    if (selectedReqId) {
      void loadHistory(selectedReqId);
    }
  }, [selectedReqId, loadHistory]);

  const selectedReq = requisitions.find((r) => r.id === selectedReqId) ?? null;

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-lg w-fit">
            Compliance &amp; Traceability
          </span>
          <h1 className="text-headline-lg text-on-surface">Audit History</h1>
        </div>
        {selectedReq && (
          <Link
            href={`/requisitions/${encodeURIComponent(selectedReq.id)}`}
            className="inline-flex items-center gap-1 px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
          >
            Open {selectedReq.requisitionNumber}
            <Icon name="chevron_right" className="text-base" />
          </Link>
        )}
      </div>

      {/* Requisition Selector */}
      <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-sm flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex items-center gap-space-sm flex-1 min-w-[260px]">
          <label
            htmlFor="audit-req-select"
            className="text-label-lg text-on-surface-variant whitespace-nowrap"
          >
            Requisition:
          </label>
          <div className="relative flex-1 max-w-md">
            <select
              id="audit-req-select"
              value={selectedReqId}
              disabled={loadingList || requisitions.length === 0}
              onChange={(e) => setSelectedReqId(e.target.value)}
              className="w-full h-[38px] pl-3 pr-8 rounded-xl bg-surface-container-low text-on-surface text-label-lg appearance-none cursor-pointer focus:outline-none"
            >
              {requisitions.map((req) => (
                <option key={req.id} value={req.id}>
                  {req.requisitionNumber} — {req.title} ({req.status})
                </option>
              ))}
            </select>
            <Icon
              name="expand_more"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-on-surface-variant text-lg pointer-events-none"
            />
          </div>
        </div>
        <Button
          variant="surface"
          icon="refresh"
          disabled={!selectedReqId || loadingHistory}
          onClick={() => void loadHistory(selectedReqId)}
        >
          Refresh
        </Button>
      </div>

      {/* Audit Table */}
      {loadingList || loadingHistory ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={6} />
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load Audit History"
          message={error}
          endpoint={
            selectedReqId
              ? `GET /requisitions/${selectedReqId}/history`
              : 'GET /requisitions'
          }
          onRetry={() =>
            selectedReqId ? void loadHistory(selectedReqId) : void loadRequisitions()
          }
        />
      ) : events.length === 0 ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <EmptyState
            icon="history"
            title="No audit events found"
            description="Select a requisition to view its immutable activity timeline."
          />
        </div>
      ) : (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low text-label-sm uppercase text-on-surface-variant">
                  <th className="py-3 px-space-md whitespace-nowrap">
                    Timestamp
                  </th>
                  <th className="py-3 px-space-md whitespace-nowrap">Actor</th>
                  <th className="py-3 px-space-md whitespace-nowrap">Event</th>
                  <th className="py-3 px-space-md whitespace-nowrap">
                    Status Transition
                  </th>
                  <th className="py-3 px-space-md">Comment</th>
                  <th className="py-3 px-space-md text-right whitespace-nowrap">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container/60">
                {events.map((ev) => (
                  <tr
                    key={ev.id}
                    className="hover:bg-surface-container-low/60 transition-colors"
                  >
                    <td className="py-3.5 px-space-md text-body-sm text-on-surface-variant whitespace-nowrap tabular-nums">
                      {formatDateTime(ev.createdAt)}
                    </td>
                    <td className="py-3.5 px-space-md whitespace-nowrap">
                      <div className="flex items-center gap-space-xs">
                        <span className="text-title-md text-on-surface">
                          {ev.actor.name}
                        </span>
                        <RoleBadge role={ev.actor.role} />
                      </div>
                    </td>
                    <td className="py-3.5 px-space-md whitespace-nowrap">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-surface-container text-on-surface text-label-md">
                        {EVENT_LABELS[ev.eventType] ?? ev.eventType}
                      </span>
                    </td>
                    <td className="py-3.5 px-space-md whitespace-nowrap text-label-md text-on-surface-variant">
                      {ev.previousStatus} → {ev.newStatus}
                    </td>
                    <td className="py-3.5 px-space-md text-body-sm text-on-surface min-w-[200px]">
                      {ev.comment ?? '—'}
                    </td>
                    <td className="py-3.5 px-space-md text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => setSelectedEvent(ev)}
                      >
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Event Details Modal */}
      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={
          selectedEvent
            ? EVENT_LABELS[selectedEvent.eventType] ?? selectedEvent.eventType
            : 'Audit Event'
        }
        subtitle={
          selectedEvent ? formatDateTime(selectedEvent.createdAt) : undefined
        }
        footer={
          <Button
            variant="primary-container"
            onClick={() => setSelectedEvent(null)}
          >
            Close
          </Button>
        }
      >
        {selectedEvent && (
          <div className="flex flex-col gap-space-md text-body-sm">
            <div className="grid grid-cols-2 gap-space-sm bg-surface-container-low p-space-md rounded-xl">
              <div>
                <span className="text-label-sm uppercase text-on-surface-variant block">
                  Actor
                </span>
                <span className="text-title-md text-on-surface">
                  {selectedEvent.actor.name} ({selectedEvent.actor.role})
                </span>
              </div>
              <div>
                <span className="text-label-sm uppercase text-on-surface-variant block">
                  Status
                </span>
                <span className="text-title-md text-on-surface">
                  {selectedEvent.previousStatus} → {selectedEvent.newStatus}
                </span>
              </div>
            </div>
            {selectedEvent.comment && (
              <div>
                <span className="text-label-sm uppercase text-on-surface-variant block mb-1">
                  Comment
                </span>
                <p className="text-on-surface">{selectedEvent.comment}</p>
              </div>
            )}
            {selectedEvent.details && (
              <div>
                <span className="text-label-sm uppercase text-on-surface-variant block mb-1">
                  Event Details
                </span>
                <pre className="p-space-md rounded-xl bg-surface-container-low text-label-sm font-mono overflow-x-auto text-on-surface">
                  {JSON.stringify(selectedEvent.details, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}