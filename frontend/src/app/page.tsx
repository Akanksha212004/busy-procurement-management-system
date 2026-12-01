'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/src/context/AuthContext';
import { LoadingKpiGridSkeleton } from '@/src/components/ui';

export default function HomePage() {
  const { user, status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'loading') return;

    if (status === 'authenticated' && user) {
      router.replace(
        user.role === 'APPROVER'
          ? '/dashboard/approver'
          : '/dashboard/requester'
      );
      return;
    }

    router.replace('/login');
  }, [status, user, router]);

  return (
    <main className="min-h-screen bg-surface p-space-xl flex items-center justify-center">
      <div className="w-full max-w-4xl">
        <LoadingKpiGridSkeleton count={4} />
      </div>
    </main>
  );
}
