# Procurement Portal — Next.js Frontend

Production-ready **Next.js App Router** frontend for the **Procurement Portal**, built with React 19, TypeScript, Tailwind CSS v4, React Hook Form, Zod, and Recharts. Designed to preserve the visual layout, typography, colors, forms, and workflows of the 8 uploaded HTML reference screens across all 11 application screens, and integrate with a separate Node.js, Express, TypeScript, Prisma, and PostgreSQL backend.

> **Strict Zero-Mock Policy**: This frontend contains **no dummy data, fake users, fake login shortcuts, fabricated dashboard metrics, or mock API responses**. All data and authentication requests go through the centralized typed API client (`src/services/api/`) configured via `NEXT_PUBLIC_API_BASE_URL`. When the backend is unconfigured or unavailable, screens display explicit loading, empty, error, and retry states.

---

## 1. Tech Stack

- **Framework**: Next.js 16 (App Router, `src/app/**`, `next/link`, `next/navigation`)
- **UI & Styling**: React 19, TypeScript (`strict: true`), Tailwind CSS v4 (`@tailwindcss/postcss`)
- **Forms & Validation**: React Hook Form (`react-hook-form`), Zod (`zod`), `@hookform/resolvers`
- **Charts**: Recharts (`recharts`)
- **Typography & Icons**: Inter font family and Google Material Symbols Outlined

---

## 2. Setup & Commands

### Prerequisites
- Node.js 20+
- npm 10+
- Separate backend API server implementing the REST contracts documented in Section 6

### Local Development
```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Edit .env.local and set NEXT_PUBLIC_API_BASE_URL to your backend API base URL

# 3. Start Next.js development server (port 3000)
npm run dev
```

### Type-Check & Production Build
```bash
# Run TypeScript compiler check
npm run lint

# Build Next.js production application
npm run build

# Start production server on port 3000
npm run start
```

---

## 3. Environment Variables

Defined in `.env.example` (placeholders only — never commit real secrets):

| Variable | Required | Description | Example |
| :--- | :---: | :--- | :--- |
| `NEXT_PUBLIC_API_BASE_URL` | Yes | Base URL of the Express backend REST API (trailing slash optional). | `http://localhost:4000/api` |
| `NEXT_PUBLIC_API_TIMEOUT_MS` | Optional | HTTP request timeout in milliseconds (defaults to `15000`). | `15000` |

> **Backend Status**: No backend is connected in this repository by default. Leaving `NEXT_PUBLIC_API_BASE_URL` unset causes API calls to fail transparently with `BackendNotConnectedError` and render retryable error states rather than mock data.

---

## 4. Project Structure

```text
├── next.config.ts                              # Next.js configuration
├── postcss.config.mjs                          # Tailwind CSS v4 PostCSS plugin
├── tsconfig.json                               # Strict Next.js TypeScript config
├── .env.example                                # Placeholder-only env template
└── src/
    ├── app/
    │   ├── globals.css                         # Tailwind v4 theme tokens & base styles
    │   ├── layout.tsx                          # Root Server Layout (metadata, fonts, HTML shell)
    │   ├── providers.tsx                       # Client AuthProvider + ToastProvider
    │   ├── page.tsx                            # Role-based root redirect (/login or /dashboard/*)
    │   ├── login/page.tsx                      # Screen 1: Login
    │   └── (portal)/
    │       ├── layout.tsx                      # Authenticated portal shell (RouteGuard, Sidebar, Header)
    │       ├── dashboard/
    │       │   ├── requester/page.tsx          # Screen 2: Requester Dashboard
    │       │   └── approver/page.tsx           # Screen 3: Approver Dashboard
    │       ├── requisitions/
    │       │   ├── page.tsx                    # Screen 5: Requisitions Listing
    │       │   ├── new/page.tsx                # Screen 4a: Create Requisition
    │       │   └── [id]/
    │       │       ├── page.tsx                # Screen 6: Requisition Details
    │       │       └── edit/page.tsx           # Screen 4b: Edit Requisition
    │       ├── receiving/page.tsx              # Screen 7: Receiving
    │       ├── analytics/page.tsx              # Screen 8: Analytics
    │       ├── alerts/page.tsx                 # Screen 9: Overdue Alerts
    │       ├── audit/page.tsx                  # Screen 10: Audit History
    │       └── profile/page.tsx                # Screen 11: User Profile
    ├── components/
    │   ├── layout/                             # RouteGuard, Sidebar, Header
    │   ├── requisitions/                       # Shared RequisitionForm (create & edit)
    │   └── ui/                                 # Badge, Card, FormControls, Icon, Modal, StateDisplay, Table, Toast, UserAvatar
    ├── context/
    │   └── AuthContext.tsx                     # Session hydration (/auth/me), login/logout, approval limit checks
    ├── lib/                                    # CSV download, date/currency formatters, status transition helpers
    ├── schemas/                                # Zod validation schemas (auth, requisition, receiving)
    ├── services/api/                           # Centralized typed HTTP client and domain API services
    └── types/                                  # TypeScript API request/response and domain models
```

---

## 5. Roles, Routes & Screen Coverage

The portal supports **exactly two roles**: `REQUESTER` and `APPROVER`. Navigation items, route guards, and workflow buttons are strictly driven by the authenticated user returned by `GET /auth/me` or `POST /auth/login`.

| # | Screen | Route | Allowed Roles | Capabilities |
| :-: | :--- | :--- | :--- | :--- |
| 1 | Login | `/login` | Public | Email/password sign-in (React Hook Form + Zod), SSO initiation, forgot-password modal, IT support info |
| 2 | Requester Dashboard | `/dashboard/requester` | `REQUESTER` | Personal KPI cards, status-filterable requisition table, quick create/edit/view |
| 3 | Approver Dashboard | `/dashboard/approver` | `APPROVER` | Pending approval queue, approval-limit checks, bulk approve, mandatory rejection reason modal, Recharts volume chart, approval policy modal |
| 4 | Create / Edit Requisition | `/requisitions/new`, `/requisitions/[id]/edit` | `REQUESTER` (edit restricted to `DRAFT` / `CHANGES_REQUESTED`) | Dynamic line items (`useFieldArray`), live subtotal/tax/grand total, save draft or submit for approval |
| 5 | Requisitions Listing | `/requisitions` | `REQUESTER`, `APPROVER` | Search, status/department/date filters, sorting, pagination, approver bulk approval, CSV export |
| 6 | Requisition Details | `/requisitions/[id]` | `REQUESTER`, `APPROVER` | Full lifecycle actions, approval-limit warnings, mandatory rejection/change-request/cancellation reason modals, timeline, comments |
| 7 | Receiving | `/receiving` | `REQUESTER`, `APPROVER` | PO selector, SVG progress gauge, partial/complete receipt submission, Good/Damaged condition, receipt history, CSV export |
| 8 | Analytics | `/analytics` | `APPROVER` | Date range & department filters, Recharts spend-vs-budget composed chart and department donut chart, top vendors, report export |
| 9 | Overdue Alerts | `/alerts` | `REQUESTER`, `APPROVER` | Severity/category/status filters, SLA tracking, acknowledge & send reminder actions, CSV export |
| 10 | Audit History | `/audit` | `REQUESTER`, `APPROVER` | Actor/role/action/entity/date filters, pagination, JSON metadata modal, CSV export |
| 11 | User Profile | `/profile` | `REQUESTER`, `APPROVER` | Role & approval authority limit summary, profile/notification preferences form, change password form |

### Requisition Lifecycle & Approval Rules
`DRAFT` → `PENDING_APPROVAL` → (`APPROVED` | `REJECTED` | `CHANGES_REQUESTED`) → `ORDERED` → `PARTIALLY_RECEIVED` → `RECEIVED` (or `CANCELLED`).

- **Mandatory Reasons**: Rejections, change requests, and cancellations require a validated reason (Zod minimum 5 characters).
- **Approval Limits**: Approvers may carry an `approvalLimit` (`number | null`). Requisitions exceeding that limit surface an authority warning and disable direct and bulk approval.

---

## 6. Expected Backend API Contracts

All API calls are executed by `src/services/api/client.ts` against `NEXT_PUBLIC_API_BASE_URL` using `credentials: 'include'` and optional `Authorization: Bearer <token>` headers.

- **Standard Envelope (`ApiResponse<T>`)**: `{ "data": T, "message"?: string }`
- **Error Envelope (`ApiErrorPayload`)**: `{ "code": string, "message": string, "status"?: number, "details"?: Record<string, string[]> }`

### Authentication & Profile (`src/services/api/auth.service.ts`)
| Method | Endpoint | Request Body | Response `data` |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | `{ email, password, rememberMe }` | `{ accessToken, user }` |
| `POST` | `/auth/sso` | `{ email? }` | `{ redirectUrl }` |
| `POST` | `/auth/logout` | — | `{ success: boolean }` |
| `GET` | `/auth/me` | — | `User` (`id, name, email, role, department, approvalLimit, ...`) |
| `POST` | `/auth/forgot-password` | `{ email }` | `{ message: string }` |
| `PATCH` | `/auth/profile` | `UpdateProfilePayload` | `User` |
| `POST` | `/auth/change-password` | `{ currentPassword, newPassword }` | `{ message: string }` |

### Reference Data & Requisitions (`src/services/api/requisitions.service.ts`)
| Method | Endpoint | Query / Body | Response `data` |
| :--- | :--- | :--- | :--- |
| `GET` | `/vendors` | — | `Vendor[]` |
| `GET` | `/departments` | — | `Department[]` |
| `GET` | `/requisitions` | `search, status, department, dateFrom, dateTo, sortBy, page, pageSize` | `RequisitionListResponse` |
| `GET` | `/requisitions/:id` | — | `Requisition` |
| `POST` | `/requisitions` | `CreateRequisitionPayload` | `Requisition` |
| `POST` | `/requisitions/drafts` | `CreateRequisitionPayload` | `Requisition` |
| `PUT` | `/requisitions/:id` | `UpdateRequisitionPayload` | `Requisition` |
| `POST` | `/requisitions/:id/submit` | — | `Requisition` |
| `POST` | `/requisitions/:id/cancel` | `{ reason }` | `Requisition` |
| `POST` | `/requisitions/:id/approve` | `{ comment? }` | `Requisition` |
| `POST` | `/requisitions/:id/reject` | `{ reason }` | `Requisition` |
| `POST` | `/requisitions/:id/request-changes` | `{ reason }` | `Requisition` |
| `POST` | `/requisitions/batch-approve` | `{ requisitionIds }` | `BatchApproveResult` |
| `POST` | `/requisitions/:id/comments` | `{ body }` | `RequisitionComment` |
| `GET` | `/requisitions/export` | Filter params | `text/csv` blob |
| `GET` | `/dashboard/requester/summary` | — | `RequesterDashboardSummary` |
| `GET` | `/dashboard/approver/summary` | — | `ApproverDashboardSummary` |
| `GET` | `/dashboard/approver/queue` | `priority?` | `Requisition[]` |
| `GET` | `/dashboard/approver/statistics` | — | `ApprovalStatistics` |
| `GET` / `PUT` | `/settings/approval-policy` | `ApprovalPolicy` | `ApprovalPolicy` |

### Receiving (`src/services/api/receiving.service.ts`)
| Method | Endpoint | Query / Body | Response `data` |
| :--- | :--- | :--- | :--- |
| `GET` | `/receiving/purchase-orders` | — | `PurchaseOrderSummaryItem[]` |
| `GET` | `/receiving/purchase-orders/active` | — | `PurchaseOrder` |
| `GET` | `/receiving/purchase-orders/:id` | — | `PurchaseOrder` |
| `POST` | `/receiving/purchase-orders/:poId/receipts` | `RecordReceiptPayload` | `PurchaseOrder` |
| `GET` | `/receiving/export` | `poId?` | `text/csv` blob |

### Analytics (`src/services/api/analytics.service.ts`)
| Method | Endpoint | Query | Response `data` |
| :--- | :--- | :--- | :--- |
| `GET` | `/analytics/overview` | `range, department?` | `AnalyticsOverview` |
| `GET` | `/analytics/reports/download` | `range, department?, format` | Binary file blob |

### Overdue Alerts (`src/services/api/alerts.service.ts`)
| Method | Endpoint | Query / Body | Response `data` |
| :--- | :--- | :--- | :--- |
| `GET` | `/alerts` | `search, severity, category, status, page, pageSize` | `AlertsListResponse` |
| `GET` | `/alerts/summary` | — | `AlertsSummary` |
| `POST` | `/alerts/:id/acknowledge` | `{ note? }` | `OverdueAlert` |
| `POST` | `/alerts/:id/remind` | `{ message? }` | `{ sentAt, recipient }` |
| `GET` | `/alerts/export` | Filter params | `text/csv` blob |

### Audit History (`src/services/api/audit.service.ts`)
| Method | Endpoint | Query | Response `data` |
| :--- | :--- | :--- | :--- |
| `GET` | `/audit-logs` | `search, action, entityType, actorRole, dateFrom, dateTo, page, pageSize` | `AuditListResponse` |
| `GET` | `/audit-logs/summary` | — | `AuditSummary` |
| `GET` | `/audit-logs/export` | Filter params | `text/csv` blob |

---

## 7. Downloadable Source Archive

A fresh archive of the complete Next.js frontend source code (excluding `node_modules`, `.next`, build outputs, and secrets) is packaged at:
- `/downloads/procurement-portal-frontend.zip` (`public/downloads/procurement-portal-frontend.zip`)
