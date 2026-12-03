import type {
  OverdueAlertStatus,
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
    SUBMITTED: {
      wrapper: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
      dot: 'bg-tertiary',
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
    RECEIVED: {
      wrapper: 'bg-primary-fixed text-on-primary-fixed',
      dot: 'bg-primary',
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
  const styles: Record<
    RequisitionPriority,
    { wrapper: string; dot: string; label: string }
  > = {
    URGENT: {
      wrapper: 'bg-error-container text-on-error-container',
      dot: 'bg-error',
      label: 'Urgent',
    },
    HIGH: {
      wrapper: 'bg-tertiary-fixed text-on-tertiary-fixed',
      dot: 'bg-tertiary',
      label: 'High',
    },
    MEDIUM: {
      wrapper: 'bg-primary-fixed text-on-primary-fixed',
      dot: 'bg-primary',
      label: 'Medium',
    },
    LOW: {
      wrapper: 'bg-secondary-container text-on-secondary-container',
      dot: 'bg-secondary',
      label: 'Low',
    },
  };

  const style = styles[priority] ?? styles.MEDIUM;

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

export function AlertStatusBadge({ status }: { status: OverdueAlertStatus }) {
  const isActive = status === 'ACTIVE';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-label-sm whitespace-nowrap ${
        isActive
          ? 'bg-error-container/70 text-on-error-container'
          : 'bg-secondary-container text-on-secondary-fixed-variant'
      }`}
    >
      {isActive ? 'Active' : 'Dismissed'}
    </span>
  );
}

export function AlertSeverityBadge({ severity }: { severity: string }) {
  const isHigh =
    severity === 'URGENT' || severity === 'CRITICAL' || severity === 'HIGH';
  return (
    <span
      className={`inline-flex items-center gap-space-xs px-space-sm py-space-xs rounded-full text-label-sm shrink-0 whitespace-nowrap ${
        isHigh
          ? 'bg-error-container text-on-error-container'
          : 'bg-tertiary-fixed text-on-tertiary-fixed-variant'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isHigh ? 'bg-error' : 'bg-tertiary'
        }`}
        aria-hidden="true"
      />
      {severity}
    </span>
  );
}

export function PurchaseOrderStatusBadge({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-space-sm py-space-xs rounded-full text-label-md whitespace-nowrap bg-secondary-container text-on-secondary-container">
      <span className="w-1.5 h-1.5 rounded-full bg-primary" aria-hidden="true" />
      {status}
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