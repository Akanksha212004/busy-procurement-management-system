import type {
  AlertSeverity,
  AlertStatus,
  PurchaseOrderStatus,
  RequisitionPriority,
  RequisitionStatus,
  UserRole,
} from '@/src/types';
import { REQUISITION_STATUS_SHORT_LABELS } from '@/src/lib/requisitionStatus';

export function StatusBadge({
  status,
  labelOverride,
}: {
  status: RequisitionStatus;
  labelOverride?: string;
}) {
  const styles: Record<RequisitionStatus, { wrapper: string; dot: string }> = {
    DRAFT: {
      wrapper: 'bg-surface-container-high text-on-surface-variant',
      dot: 'bg-outline',
    },
    PENDING_APPROVAL: {
      wrapper: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
      dot: 'bg-tertiary',
    },
    CHANGES_REQUESTED: {
      wrapper: 'bg-secondary-container text-on-secondary-fixed-variant',
      dot: 'bg-secondary',
    },
    APPROVED: {
      wrapper: 'bg-primary-fixed text-on-primary-fixed-variant',
      dot: 'bg-primary',
    },
    REJECTED: {
      wrapper: 'bg-error-container text-on-error-container',
      dot: 'bg-error',
    },
    ORDERED: {
      wrapper: 'bg-secondary-container text-on-secondary-fixed',
      dot: 'bg-primary-container',
    },
    PARTIALLY_RECEIVED: {
      wrapper: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
      dot: 'bg-tertiary-container',
    },
    RECEIVED: {
      wrapper: 'bg-primary-fixed text-on-primary-fixed',
      dot: 'bg-primary',
    },
    CANCELLED: {
      wrapper: 'bg-surface-container text-on-surface-variant',
      dot: 'bg-outline',
    },
  };

  const style = styles[status] ?? styles.DRAFT;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-label-md whitespace-nowrap ${style.wrapper}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${style.dot}`}
        aria-hidden="true"
      />
      {labelOverride ?? REQUISITION_STATUS_SHORT_LABELS[status] ?? status}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: RequisitionPriority }) {
  const styles: Record<RequisitionPriority, { wrapper: string; dot: string; label: string }> = {
    OVERDUE: {
      wrapper: 'bg-error-container text-on-error-container',
      dot: 'bg-error',
      label: 'Overdue',
    },
    URGENT: {
      wrapper: 'bg-tertiary-fixed text-on-tertiary-fixed',
      dot: 'bg-tertiary',
      label: 'Urgent',
    },
    HIGH: {
      wrapper: 'bg-primary-fixed text-on-primary-fixed',
      dot: 'bg-primary',
      label: 'High',
    },
    STANDARD: {
      wrapper: 'bg-secondary-container text-on-secondary-container',
      dot: 'bg-secondary',
      label: 'Standard',
    },
  };

  const style = styles[priority] ?? styles.STANDARD;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-space-sm py-space-xs rounded-full text-label-md whitespace-nowrap ${style.wrapper}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${style.dot}`}
        aria-hidden="true"
      />
      {style.label}
    </span>
  );
}

export function AlertSeverityBadge({ severity }: { severity: AlertSeverity }) {
  const isCriticalOrHigh = severity === 'CRITICAL' || severity === 'HIGH';

  return (
    <span
      className={`inline-flex items-center gap-space-xs px-space-sm py-space-xs rounded-full text-label-sm shrink-0 whitespace-nowrap ${
        isCriticalOrHigh
          ? 'bg-error-container text-on-error-container'
          : 'bg-tertiary-fixed text-on-tertiary-fixed-variant'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isCriticalOrHigh ? 'bg-error' : 'bg-tertiary'
        }`}
        aria-hidden="true"
      />
      {severity}
    </span>
  );
}

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  const map: Record<AlertStatus, { label: string; className: string }> = {
    OPEN: {
      label: 'Open',
      className: 'bg-error-container/70 text-on-error-container',
    },
    ACKNOWLEDGED: {
      label: 'Acknowledged',
      className: 'bg-secondary-container text-on-secondary-fixed-variant',
    },
    RESOLVED: {
      label: 'Resolved',
      className: 'bg-primary-fixed text-on-primary-fixed-variant',
    },
  };
  const item = map[status];
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-label-sm whitespace-nowrap ${item.className}`}
    >
      {item.label}
    </span>
  );
}

export function PurchaseOrderStatusBadge({
  status,
}: {
  status: PurchaseOrderStatus;
}) {
  const map: Record<
    PurchaseOrderStatus,
    { label: string; wrapper: string; dot: string }
  > = {
    AWAITING_DELIVERY: {
      label: 'Awaiting Delivery',
      wrapper: 'bg-secondary-container text-on-secondary-container',
      dot: 'bg-primary',
    },
    PARTIALLY_RECEIVED: {
      label: 'Partially Received',
      wrapper: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
      dot: 'bg-tertiary',
    },
    COMPLETED: {
      label: 'Completed',
      wrapper: 'bg-primary-fixed text-on-primary-fixed-variant',
      dot: 'bg-primary',
    },
  };
  const item = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-space-sm py-space-xs rounded-full text-label-md whitespace-nowrap ${item.wrapper}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${item.dot}`}
        aria-hidden="true"
      />
      {item.label}
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  return (
    <span
      className={`inline-flex items-center px-space-sm py-space-xs rounded-full text-label-sm uppercase whitespace-nowrap ${
        role === 'APPROVER'
          ? 'bg-primary-fixed text-on-primary-fixed-variant'
          : 'bg-secondary-container text-on-secondary-container'
      }`}
    >
      {role}
    </span>
  );
}
