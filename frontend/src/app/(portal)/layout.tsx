'use client';

import { Suspense, useState, type ReactNode } from 'react';
import { Header, RouteGuard, Sidebar } from '@/src/components/layout';

export default function PortalLayout({ children }: { children: ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <RouteGuard>
      <div className="min-h-screen bg-surface text-on-surface">
        <Sidebar
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />
        <div className="lg:pl-64 min-h-screen flex flex-col">
          <Suspense
            fallback={
              <header className="fixed top-0 left-0 lg:left-64 right-0 h-16 bg-surface/80 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] z-40" />
            }
          >
            <Header onOpenMobileMenu={() => setMobileMenuOpen(true)} />
          </Suspense>
          <main className="relative pt-[88px] pb-space-lg bg-surface min-h-screen w-full px-space-md lg:px-space-lg">
            {children}
          </main>
        </div>
      </div>
    </RouteGuard>
  );
}
