'use client';

import { Suspense, useEffect, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { UserRole } from '@/src/types';
import { useAuth } from '@/src/context/AuthContext';
import {
  AccessRestrictedState,
  LoadingKpiGridSkeleton,
} from '@/src/components/ui';

export interface RouteGuardProps {
  allowedRoles?: UserRole[];
  children: ReactNode;
}

function RouteGuardInner({ allowedRoles, children }: RouteGuardProps) {
  const { user, status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (status === 'unauthenticated') {
      const qs = searchParams.toString();
      const target = qs ? `${pathname}?${qs}` : pathname;
      router.replace(`/login?redirect=${encodeURIComponent(target)}`);
    }
  }, [status, pathname, searchParams, router]);

  if (status === 'loading' || status === 'unauthenticated') {
    return (
      <div className="flex flex-col gap-space-lg">
        <LoadingKpiGridSkeleton count={4} />
      </div>
    );
  }

  // When authenticated, strictly enforce role-based access.
  if (
    status === 'authenticated' &&
    user &&
    allowedRoles &&
    !allowedRoles.includes(user.role)
  ) {
    const fallbackHref =
      user.role === 'APPROVER' ? '/dashboard/approver' : '/dashboard/requester';
    return (
      <AccessRestrictedState
        requiredRole={allowedRoles.join(' / ')}
        currentRole={user.role}
        fallbackHref={fallbackHref}
      />
    );
  }

  // When backend is unavailable (not configured or unreachable), allow screens to render
  // their real layout + honest backend-unavailable error/retry states without fake auth.
  return <>{children}</>;
}

export function RouteGuard(props: RouteGuardProps) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-space-lg">
          <LoadingKpiGridSkeleton count={4} />
        </div>
      }
    >
      <RouteGuardInner {...props} />
    </Suspense>
  );
}
