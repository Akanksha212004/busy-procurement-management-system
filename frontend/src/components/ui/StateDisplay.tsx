'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import { Button } from './FormControls';

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-space-xl px-space-md gap-space-sm">
      <div className="w-12 h-12 rounded-xl bg-surface-container-low text-on-surface-variant flex items-center justify-center">
        <Icon name={icon} className="text-2xl" />
      </div>
      <h3 className="text-title-lg text-on-surface">{title}</h3>
      <p className="text-body-sm text-on-surface-variant max-w-md">
        {description}
      </p>
      {action && <div className="mt-space-xs">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load data',
  message,
  endpoint,
  onRetry,
  retrying = false,
}: {
  title?: string;
  message: string;
  endpoint?: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div
      role="alert"
      className="bg-surface-container-lowest rounded-xl p-space-xl shadow-sm flex flex-col items-center text-center gap-space-sm"
    >
      <div className="w-12 h-12 rounded-xl bg-error-container text-on-error-container flex items-center justify-center">
        <Icon name="cloud_off" className="text-2xl" />
      </div>
      <h3 className="text-title-lg text-on-surface">{title}</h3>
      <p className="text-body-sm text-on-surface-variant max-w-lg">{message}</p>
      {endpoint && (
        <code className="px-space-sm py-1 rounded-lg bg-surface-container-low text-label-sm text-on-surface-variant font-mono">
          {endpoint}
        </code>
      )}
      {onRetry && (
        <div className="mt-space-xs">
          <Button
            variant="primary-container"
            icon="refresh"
            onClick={onRetry}
            disabled={retrying}
          >
            {retrying ? 'Retrying...' : 'Retry Request'}
          </Button>
        </div>
      )}
    </div>
  );
}

export function BackendConnectionBanner({
  message,
  onRetry,
  retrying = false,
}: {
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div
      role="status"
      className="bg-surface-container-lowest rounded-xl px-space-md py-space-sm shadow-sm flex flex-wrap items-center justify-between gap-space-md border border-outline-variant/40"
    >
      <div className="flex items-center gap-space-sm min-w-0">
        <span className="w-8 h-8 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed-variant flex items-center justify-center shrink-0">
          <Icon name="cloud_off" className="text-lg" />
        </span>
        <div className="min-w-0">
          <p className="text-label-lg text-on-surface font-semibold">
            Backend API Unavailable
          </p>
          <p className="text-body-sm text-on-surface-variant">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button
          variant="surface"
          size="sm"
          icon="refresh"
          onClick={onRetry}
          disabled={retrying}
        >
          {retrying ? 'Retrying...' : 'Retry'}
        </Button>
      )}
    </div>
  );
}

export function AccessRestrictedState({
  requiredRole,
  currentRole,
  fallbackHref,
}: {
  requiredRole: string;
  currentRole?: string;
  fallbackHref: string;
}) {
  return (
    <div className="bg-surface-container-lowest rounded-xl p-space-xl shadow-sm flex flex-col items-center text-center gap-space-sm max-w-xl mx-auto mt-space-lg">
      <div className="w-12 h-12 rounded-xl bg-error-container text-on-error-container flex items-center justify-center">
        <Icon name="lock" className="text-2xl" />
      </div>
      <h2 className="text-headline-sm text-on-surface">
        Role Access Restricted
      </h2>
      <p className="text-body-md text-on-surface-variant">
        This view requires the <strong>{requiredRole}</strong> role.
        {currentRole
          ? ` Your authenticated account currently holds the ${currentRole} role.`
          : ''}
      </p>
      <div className="mt-space-xs">
        <Link
          href={fallbackHref}
          className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
        >
          <Icon name="arrow_back" className="text-lg" />
          Return to Authorized Workspace
        </Link>
      </div>
    </div>
  );
}

export function LoadingTableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div
      className="p-space-lg flex flex-col gap-space-sm animate-pulse"
      aria-busy="true"
      aria-label="Loading table rows"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-11 rounded-lg bg-surface-container-low w-full"
        />
      ))}
    </div>
  );
}

export function LoadingKpiGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter animate-pulse"
      aria-busy="true"
      aria-label="Loading metrics"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="bg-surface-container-lowest rounded-xl p-space-lg shadow-sm h-32 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <div className="h-4 w-28 rounded bg-surface-container" />
            <div className="h-10 w-10 rounded-xl bg-surface-container-low" />
          </div>
          <div className="h-7 w-24 rounded bg-surface-container" />
        </div>
      ))}
    </div>
  );
}
