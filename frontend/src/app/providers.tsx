'use client';

import type { ReactNode } from 'react';
import { AuthProvider } from '@/src/context/AuthContext';
import { ToastProvider } from '@/src/components/ui';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ToastProvider>{children}</ToastProvider>
    </AuthProvider>
  );
}
