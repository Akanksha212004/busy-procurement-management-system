'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import { alertsService, getErrorMessage } from '@/src/services/api';
import type { OverdueAlert } from '@/src/types';
import {
  AlertSeverityBadge,
  Button,
  Icon,
  RoleBadge,
  UserAvatar,
} from '@/src/components/ui';
import { formatCurrency } from '@/src/lib/format';

export interface HeaderProps {
  onOpenMobileMenu?: () => void;
}

export function Header({ onOpenMobileMenu }: HeaderProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, logout } = useAuth();
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') ?? '');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [alerts, setAlerts] = useState<OverdueAlert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchQuery(searchParams.get('q') ?? '');
  }, [searchParams]);

  const fetchRecentAlerts = useCallback(async () => {
    setAlertsLoading(true);
    setAlertsError(null);
    try {
      const response = await alertsService.list({ status: 'OPEN', pageSize: 5 });
      setAlerts(response.data.items);
    } catch (err) {
      setAlerts([]);
      setAlertsError(getErrorMessage(err));
    } finally {
      setAlertsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (notificationsOpen) {
      void fetchRecentAlerts();
    }
  }, [notificationsOpen, fetchRecentAlerts]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
      if (
        profileRef.current &&
        !profileRef.current.contains(e.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotificationsOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleGlobalSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    router.push(
      trimmed
        ? `/requisitions?q=${encodeURIComponent(trimmed)}`
        : '/requisitions'
    );
  };

  const handleSignOut = async () => {
    setProfileOpen(false);
    await logout();
    router.push('/login');
  };

  return (
    <header className="fixed top-0 left-0 lg:left-64 right-0 h-16 bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] z-40 px-space-md lg:px-space-lg flex items-center justify-between gap-space-sm sm:gap-space-md">
      <div className="flex items-center gap-space-sm flex-1 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-2 rounded-xl text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer shrink-0"
          >
            <Icon name="menu" className="text-xl" />
          </button>
        )}

        <form
          onSubmit={handleGlobalSearch}
          className="flex items-center gap-space-sm bg-surface-container-lowest px-space-sm sm:px-space-md py-1.5 rounded-xl w-full max-w-80 min-w-0 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:ring-2 focus-within:ring-primary/20 transition-all"
        >
          <Icon
            name="search"
            className="text-on-surface-variant text-lg shrink-0"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search requisitions, POs, vendors..."
            aria-label="Global search requisitions, POs, vendors"
            className="w-full min-w-0 bg-transparent text-body-sm text-on-surface placeholder:text-on-surface-variant focus:outline-none"
          />
        </form>
      </div>

      <div className="flex items-center gap-space-xs sm:gap-space-md shrink-0">
        {/* Authenticated Role Badge or Sign In Link */}
        {isAuthenticated && user ? (
          <div className="flex items-center gap-space-xs">
            <RoleBadge role={user.role} />
            {user.role === 'APPROVER' && user.approvalLimit !== undefined && (
              <span className="hidden xl:inline-flex items-center px-space-sm py-space-xs rounded-full bg-surface-container-low text-on-surface-variant text-label-sm tabular-nums whitespace-nowrap">
                Limit: {formatCurrency(user.approvalLimit)}
              </span>
            )}
          </div>
        ) : (
          <Link
            href="/login"
            className="inline-flex items-center gap-1 px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container hover:bg-primary-fixed hover:text-on-primary-fixed text-label-sm uppercase transition-colors whitespace-nowrap"
          >
            Sign In Required
          </Link>
        )}

        {/* Notifications Popover (Live API backed) */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              setNotificationsOpen((prev) => !prev);
              setProfileOpen(false);
            }}
            aria-label="View overdue procurement alerts"
            aria-expanded={notificationsOpen}
            className="relative p-space-xs rounded-full text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer flex items-center justify-center"
          >
            <Icon name="notifications" />
            {alerts.length > 0 && (
              <span
                className="absolute top-1 right-1 w-2 h-2 rounded-full bg-error"
                aria-hidden="true"
              />
            )}
          </button>

          {notificationsOpen && (
            <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 bg-surface-container-lowest rounded-card shadow-xl z-50 overflow-hidden">
              <div className="px-space-md py-space-sm bg-surface-container-low flex items-center justify-between">
                <span className="text-title-md text-on-surface">
                  Overdue Alerts
                </span>
                <Link
                  href="/alerts"
                  onClick={() => setNotificationsOpen(false)}
                  className="text-label-md text-primary hover:underline"
                >
                  View all alerts
                </Link>
              </div>
              <div className="max-h-80 overflow-y-auto">
                {alertsLoading ? (
                  <div className="p-space-md flex flex-col gap-space-xs animate-pulse">
                    <div className="h-12 rounded-lg bg-surface-container-low" />
                    <div className="h-12 rounded-lg bg-surface-container-low" />
                  </div>
                ) : alertsError ? (
                  <div className="p-space-md flex flex-col items-center text-center gap-space-xs">
                    <Icon
                      name="cloud_off"
                      className="text-xl text-on-surface-variant"
                    />
                    <p className="text-body-sm text-on-surface-variant">
                      {alertsError}
                    </p>
                    <Button
                      size="sm"
                      variant="subtle"
                      icon="refresh"
                      onClick={() => void fetchRecentAlerts()}
                    >
                      Retry
                    </Button>
                  </div>
                ) : alerts.length === 0 ? (
                  <div className="p-space-lg text-center">
                    <p className="text-body-sm text-on-surface-variant">
                      No open overdue alerts.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-surface-container">
                    {alerts.map((alert) => {
                      const targetHref =
                        alert.referenceType === 'PURCHASE_ORDER'
                          ? `/receiving?po=${encodeURIComponent(alert.referenceId)}`
                          : `/requisitions/${encodeURIComponent(alert.referenceId)}`;
                      return (
                        <Link
                          key={alert.id}
                          href={targetHref}
                          onClick={() => setNotificationsOpen(false)}
                          className="block px-space-md py-space-sm hover:bg-surface-container-low transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <AlertSeverityBadge severity={alert.severity} />
                            <span className="text-label-sm text-primary">
                              {alert.referenceNumber}
                            </span>
                          </div>
                          <p className="text-label-lg text-on-surface truncate">
                            {alert.title}
                          </p>
                          <p className="text-body-sm text-on-surface-variant truncate">
                            {alert.description}
                          </p>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Account Menu */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setNotificationsOpen(false);
            }}
            aria-label="Open account menu"
            aria-expanded={profileOpen}
            className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 cursor-pointer flex items-center"
          >
            {isAuthenticated && user ? (
              <UserAvatar
                src={user.avatarUrl}
                name={user.name}
                initials={user.initials}
                size="md"
              />
            ) : (
              <span className="w-8 h-8 rounded-full bg-surface-container-high text-on-surface-variant flex items-center justify-center">
                <Icon name="person" className="text-lg" />
              </span>
            )}
          </button>

          {profileOpen && (
            <div className="absolute right-0 mt-2 w-64 bg-surface-container-lowest rounded-card shadow-xl z-50 overflow-hidden">
              {isAuthenticated && user ? (
                <>
                  <div className="px-space-md py-space-md bg-surface-container-low">
                    <p className="text-title-md text-on-surface truncate">
                      {user.name}
                    </p>
                    <p className="text-body-sm text-on-surface-variant truncate">
                      {user.email}
                    </p>
                    <div className="mt-1.5 flex items-center gap-space-xs">
                      <RoleBadge role={user.role} />
                    </div>
                  </div>
                  <div className="p-space-xs flex flex-col">
                    <Link
                      href="/profile"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-space-sm px-space-sm py-2 rounded-lg text-body-sm text-on-surface hover:bg-surface-container-low transition-colors"
                    >
                      <Icon
                        name="person"
                        className="text-lg text-on-surface-variant"
                      />
                      User Profile &amp; Preferences
                    </Link>
                    <Link
                      href="/audit"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-space-sm px-space-sm py-2 rounded-lg text-body-sm text-on-surface hover:bg-surface-container-low transition-colors"
                    >
                      <Icon
                        name="history"
                        className="text-lg text-on-surface-variant"
                      />
                      Audit History
                    </Link>
                    <div className="h-px bg-surface-container my-1" />
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="w-full flex items-center gap-space-sm px-space-sm py-2 rounded-lg text-body-sm text-error hover:bg-error-container/40 transition-colors cursor-pointer"
                    >
                      <Icon name="logout" className="text-lg" />
                      Sign Out
                    </button>
                  </div>
                </>
              ) : (
                <div className="p-space-md flex flex-col gap-space-sm">
                  <p className="text-title-md text-on-surface">Not Signed In</p>
                  <p className="text-body-sm text-on-surface-variant">
                    Connect the backend API and sign in with your enterprise
                    account.
                  </p>
                  <Link
                    href="/login"
                    onClick={() => setProfileOpen(false)}
                    className="inline-flex items-center justify-center gap-space-xs px-space-md py-space-xs rounded-xl bg-primary-container text-on-primary text-label-lg hover:bg-primary transition-colors"
                  >
                    <Icon name="login" className="text-base" />
                    Go to Login
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
