# Submission

Fill this in and commit it. This is the first file we open.

## Links

- **GitHub repository:** https://github.com/Akanksha212004/busy-procurement-management-system
- **Live application:** https://busy-procurement-management-system-sigma.vercel.app/alerts

## Notes for the reviewer

The application is deployed and can be accessed using the live link above. The backend is hosted on Render, so the first API request after a period of inactivity may take some time while the service wakes up.
The application supports two roles: REQUESTER and APPROVER. Access to role-specific functionality is determined by the authenticated user session.
Please use the demo credentials below to explore the application.

## Demo credentials

| Role | Email | Password |
|------|-------|----------|
| REQUESTER | akankshayadav212004@gmail.com | Kajal*1307 |
| APPROVER | | |

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | Next.js, React, TypeScript, Tailwind CSS | Component-based UI, type safety, and responsive interface development. |
| Backend | Node.js, Express.js, TypeScript, Prisma | REST APIs, business logic, authentication, and structured backend development. |
| Database | Supabase PostgreSQL | Relational data storage for users, requisitions, approvals, orders, and activity records. |
| Hosting | Vercel (frontend), Render (backend), Supabase (database) | Managed deployment, hosting, and cloud database infrastructure. |

## Goal checklist

Mark each honestly. Partial is fine — say what is partial.

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | User authentication and session management | Done | Login, logout, and authenticated user handling. |
| 2 | Role-based access control | Partial | Separate REQUESTER and APPROVER permissions but due to less time the UI lacks the APPROVER panel. |
| 3 | Create and manage purchase requisitions | Done | Requisition creation, draft management, editing, and submission. |
| 4 | Requisition approval workflow | Done | Approvers can review, approve, or reject assigned requests. |
| 5 | Requisition status and history tracking | Done | Status transitions and requisition history. |
| 6 | Purchase order management | Done | Order-related workflow for approved requisitions. |
| 7 | Receiving and delivery tracking | Partial | Receiving workflow is implemented; further end-to-end verification is needed. |
| 8 | Role-specific dashboards | Done | Separate requester and approver dashboard views. |
| 9 | Alerts and notifications | Partial | Alerts interface is deployed; complete end-to-end notification verification remains. |
| 10 | Audit trail and procurement analytics | Partial | Audit and analytics functionality is implemented; further validation and refinement are needed. |


## How much time did you actually spend?

Approximately 3 calendar days, including implementation, debugging, database setup, deployment, and integration work.


## What would you do next, with another 12 hours?

1. Perform complete end-to-end testing of both requester and approver workflows.

2. Improve frontend-backend integration and verify all API endpoints.

3. Strengthen validation, error handling, and loading states.

4. Verify alerts, audit history, and receiving workflows with real database records.

5. Add automated API and integration tests.

6. Improve deployment reliability and application performance.


## What are you least happy with in this codebase, and why?

The part I am least happy with is the consistency of frontend-backend integration. During development, some frontend service calls and backend API routes required additional alignment. This made integration and deployment debugging more time-consuming than expected.