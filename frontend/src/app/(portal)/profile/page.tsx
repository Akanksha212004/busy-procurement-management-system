'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import {
  Button,
  ErrorState,
  Icon,
  LoadingTableSkeleton,
  RoleBadge,
  UserAvatar,
} from '@/src/components/ui';
import { formatCurrency } from '@/src/lib/format';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function UserProfilePage() {
  const router = useRouter();
  const { user, status, error, refreshSession, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    await logout();
    router.replace('/login');
  };

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-col gap-space-xs">
          <span className="text-label-sm uppercase tracking-wider text-primary bg-primary-fixed px-space-sm py-space-xs rounded-lg w-fit">
            Account &amp; Role Settings
          </span>
          <h1 className="text-headline-lg text-on-surface">User Profile</h1>
        </div>
        {user && (
          <Button
            variant="danger"
            icon="logout"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
          >
            {signingOut ? 'Signing Out...' : 'Sign Out'}
          </Button>
        )}
      </div>

      {status === 'loading' ? (
        <div className="bg-surface-container-lowest rounded-xl shadow-sm">
          <LoadingTableSkeleton rows={5} />
        </div>
      ) : !user ? (
        <div className="flex flex-col gap-space-md">
          <ErrorState
            title="Authenticated profile unavailable"
            message={
              error ??
              'Sign in through the backend to load your profile, role permissions, and approval limits.'
            }
            endpoint="GET /auth/me"
            onRetry={() => void refreshSession()}
          />
          <div className="flex justify-center">
            <Link
              href="/login"
              className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
            >
              <Icon name="login" className="text-lg" />
              Go to Sign In
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
          {/* Identity Summary Card */}
          <aside className="lg:col-span-5 bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-lg">
            <div className="flex items-center gap-space-md">
              <UserAvatar
                name={user.name}
                initials={getInitials(user.name)}
                size="md"
                className="w-14 h-14 text-title-lg"
              />
              <div className="min-w-0">
                <h2 className="text-headline-sm text-on-surface truncate">
                  {user.name}
                </h2>
                <p className="text-body-sm text-on-surface-variant truncate">
                  {user.email}
                </p>
                <div className="mt-1.5">
                  <RoleBadge role={user.role} />
                </div>
              </div>
            </div>

            <div className="bg-surface-container-low rounded-xl p-space-md flex flex-col gap-space-sm text-body-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Department</span>
                <span className="text-title-md text-on-surface">
                  {user.department || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Role</span>
                <span className="text-title-md text-on-surface">
                  {user.role}
                </span>
              </div>
            </div>

            {user.role === 'APPROVER' && (
              <div className="bg-primary-fixed/50 rounded-xl p-space-md flex flex-col gap-1">
                <span className="text-label-sm uppercase text-on-primary-fixed-variant">
                  Authorized Approval Limit
                </span>
                <span className="text-headline-md text-primary tabular-nums">
                  {user.approvalLimit != null
                    ? formatCurrency(user.approvalLimit)
                    : 'Not set'}
                </span>
                <p className="text-body-sm text-on-primary-fixed-variant">
                  Requisitions above this threshold require escalation to a
                  higher approval tier.
                </p>
              </div>
            )}
          </aside>

          {/* Info Panel */}
          <section className="lg:col-span-7 bg-surface-container-lowest rounded-xl p-space-lg shadow-sm flex flex-col gap-space-md">
            <h2 className="text-headline-sm text-on-surface">
              Account Management
            </h2>
            <p className="text-body-md text-on-surface-variant">
              Your account details, department assignment, and approval limits
              are managed centrally by your organization&apos;s procurement
              administrator.
            </p>
            <div className="flex flex-wrap gap-space-sm pt-space-xs">
              <Link
                href="/requisitions"
                className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-surface-container text-on-surface text-label-lg hover:bg-surface-container-high transition-colors"
              >
                <Icon name="receipt_long" className="text-lg" />
                View Requisitions
              </Link>
              <Link
                href="/audit"
                className="inline-flex items-center gap-space-xs px-space-md py-space-sm rounded-xl bg-surface-container text-on-surface text-label-lg hover:bg-surface-container-high transition-colors"
              >
                <Icon name="history" className="text-lg" />
                Audit History
              </Link>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}