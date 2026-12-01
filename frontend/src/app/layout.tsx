import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: 'Procurement Portal',
  description:
    'Procurement management portal with Requester and Approver dashboards, purchase requisitions, goods receiving, and spend analytics.',
  openGraph: {
    title: 'Procurement Portal',
    description:
      'Procurement management portal with Requester and Approver dashboards, purchase requisitions, goods receiving, and spend analytics.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Procurement Portal',
    description:
      'Procurement management portal with Requester and Approver dashboards, purchase requisitions, goods receiving, and spend analytics.',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-surface font-sans text-body-md text-on-surface antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
