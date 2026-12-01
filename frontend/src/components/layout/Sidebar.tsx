'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import type { UserRole } from '@/src/types';
import { Icon } from '@/src/components/ui';

export interface NavItem {
  label: string;
  href: string;
  icon: string;
  roles: UserRole[];
  match: (pathname: string) => boolean;
}

const ALL_NAV_ITEMS: NavItem[] = [
  {
    label: 'Requester Dashboard',
    href: '/dashboard/requester',
    icon: 'dashboard',
    roles: ['REQUESTER'],
    match: (p) => p === '/dashboard/requester',
  },
  {
    label: 'Approver Dashboard',
    href: '/dashboard/approver',
    icon: 'fact_check',
    roles: ['APPROVER'],
    match: (p) => p === '/dashboard/approver',
  },
  {
    label: 'Requisitions',
    href: '/requisitions',
    icon: 'receipt_long',
    roles: ['REQUESTER', 'APPROVER'],
    match: (p) =>
      p === '/requisitions' ||
      (p.startsWith('/requisitions/') && p !== '/requisitions/new'),
  },
  {
    label: 'Create Requisition',
    href: '/requisitions/new',
    icon: 'add_shopping_cart',
    roles: ['REQUESTER'],
    match: (p) => p === '/requisitions/new',
  },
  {
    label: 'Receiving',
    href: '/receiving',
    icon: 'inventory_2',
    roles: ['REQUESTER', 'APPROVER'],
    match: (p) => p.startsWith('/receiving'),
  },
  {
    label: 'Analytics',
    href: '/analytics',
    icon: 'bar_chart',
    roles: ['APPROVER'],
    match: (p) => p.startsWith('/analytics'),
  },
  {
    label: 'Overdue Alerts',
    href: '/alerts',
    icon: 'notifications_active',
    roles: ['REQUESTER', 'APPROVER'],
    match: (p) => p.startsWith('/alerts'),
  },
  {
    label: 'Audit History',
    href: '/audit',
    icon: 'history',
    roles: ['REQUESTER', 'APPROVER'],
    match: (p) => p.startsWith('/audit'),
  },
  {
    label: 'User Profile',
    href: '/profile',
    icon: 'person',
    roles: ['REQUESTER', 'APPROVER'],
    match: (p) => p.startsWith('/profile'),
  },
];

export interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, logout } = useAuth();

  // Strictly filter navigation by authenticated user's role.
  // When backend is not yet connected (unauthenticated preview of offline states),
  // expose all screen routes so every screen's layout and error/retry state is accessible.
  const navItems =
    isAuthenticated && user
      ? ALL_NAV_ITEMS.filter((item) => item.roles.includes(user.role))
      : ALL_NAV_ITEMS;

  const homeHref =
    user?.role === 'APPROVER' ? '/dashboard/approver' : '/dashboard/requester';

  const handleSignOut = async () => {
    await logout();
    onCloseMobile?.();
    router.push('/login');
  };

  const navContent = (
    <>
      <div className="px-space-lg mb-space-xl flex items-center justify-between gap-space-sm">
        <Link
          href={homeHref}
          onClick={onCloseMobile}
          className="flex items-center gap-space-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inverse-primary rounded-lg"
        >
          <span className="text-headline-sm tracking-tight text-inverse-on-surface">
            Procurement Portal
          </span>
        </Link>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-inverse-on-surface/70 hover:text-inverse-on-surface hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Icon name="close" className="text-lg" />
          </button>
        )}
      </div>

      <nav
        aria-label="Primary Procurement Navigation"
        className="flex-1 px-space-md flex flex-col gap-space-xs overflow-y-auto"
      >
        {isAuthenticated && user && (
          <span className="px-space-md pb-space-xs text-label-sm uppercase tracking-wider text-inverse-on-surface/50">
            {user.role === 'APPROVER' ? 'Approver Portal' : 'Requester Portal'}
          </span>
        )}

        {navItems.map((item) => {
          const isActive = item.match(pathname);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onCloseMobile}
              aria-current={isActive ? 'page' : undefined}
              className={`flex items-center px-space-md py-space-sm rounded-xl transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-primary-container text-on-primary-container font-bold'
                  : 'text-label-lg text-inverse-on-surface/80 hover:bg-primary-container hover:text-on-primary-container'
              }`}
            >
              <Icon name={item.icon} className="mr-3 text-[22px]" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="px-space-md pt-space-md border-t border-white/10 flex flex-col gap-space-xs">
        {isAuthenticated ? (
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full flex items-center px-space-md py-space-sm rounded-xl text-label-lg text-inverse-on-surface/75 hover:bg-white/10 hover:text-inverse-on-surface transition-all whitespace-nowrap cursor-pointer"
          >
            <Icon name="logout" className="mr-3 text-[20px]" />
            <span>Sign Out</span>
          </button>
        ) : (
          <Link
            href="/login"
            onClick={onCloseMobile}
            className="flex items-center px-space-md py-space-sm rounded-xl text-label-lg text-inverse-on-surface/80 hover:bg-white/10 hover:text-inverse-on-surface transition-all whitespace-nowrap"
          >
            <Icon name="login" className="mr-3 text-[20px]" />
            <span>Sign In</span>
          </Link>
        )}
      </div>
    </>
  );

  return (
    <>
      <aside className="hidden lg:flex fixed left-0 top-0 h-full w-64 bg-inverse-surface text-inverse-on-surface z-50 flex-col pt-space-lg pb-space-xl">
        {navContent}
      </aside>

      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Drawer"
        >
          <div
            className="fixed inset-0 bg-inverse-surface/50 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative w-64 max-w-[85vw] h-full bg-inverse-surface text-inverse-on-surface flex flex-col pt-space-lg pb-space-xl shadow-2xl z-10">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
