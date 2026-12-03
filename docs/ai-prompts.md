# AI prompts

The prompts you actually used, in the order you used them, grouped by what you were trying to achieve. For each significant one: what you asked, what you got back, and what you had to correct.

Include at least one prompt that produced something wrong, and what you did about it.

If you did not use AI at all, say so here, and describe your process instead.

## <What you were trying to achieve>


## 1. Frontend Development – Converting UI Designs into Next.js

### Prompt
I have eight HTML files containing the UI designs for a Procurement Management System. Convert these static designs into a responsive frontend using Next.js App Router, React, TypeScript, and Tailwind CSS.
Use reusable components, maintain a clean enterprise SaaS design, and implement separate experiences for REQUESTER and APPROVER roles. Use a centralized API service layer and avoid dummy data, fake login functionality, or hardcoded dashboard statistics.

### What you got
The AI generated the initial Next.js frontend structure, pages, reusable components, layouts, and API integration architecture based on the supplied designs.

### What you corrected
Updated the branding to Procurement Portal instead of BUSY.
Ensured that exactly two roles were supported: REQUESTER and APPROVER.
Removed the idea of a frontend role switcher; roles must come from the authenticated session/API.
Emphasized real API integration instead of fabricated dashboard data.
Added proper loading, empty, error, and retry states.


## 2. Backend Foundation and Authentication – Module 1

### Prompt
Build the backend foundation for the Procurement Management System using Node.js, Express.js, TypeScript, Prisma ORM, and PostgreSQL hosted on Supabase.
Implement user registration and login, JWT-based authentication using HttpOnly cookies, password hashing with bcrypt, role-based authorization, and Zod validation. Do not use Firebase, MongoDB, or Supabase Auth.

### What you got
The AI generated the Express backend structure, Prisma user model, authentication routes, controllers, services, middleware, and validation logic.

### What you corrected
Kept authentication independent of Supabase Auth.
Ensured that JWTs were stored in HttpOnly cookies rather than localStorage.
Added role-based authorization for REQUESTER and APPROVER.
Strengthened validation and authentication error handling.


## 3. Requisition Management and Line Items – Module 2

### Prompt
Implement requisition management, including creating, editing, submitting, archiving, and restoring requisitions. Support multiple line items with product names, quantities, unit prices, and line totals.
Calculate all totals on the server using decimal-safe arithmetic. Add validation and ensure that only permitted users can modify requisitions.

### What you got
The AI generated requisition APIs, line-item handling, validation schemas, database operations, and service-layer logic.

### What you corrected
An initial implementation did not fully align with the intended requisition lifecycle and business rules. I reviewed the generated logic and requested corrections so that draft editing, submission, archiving, restoration, and server-side total calculations followed the required workflow. I also reinforced the use of decimal-safe calculations instead of relying on frontend totals.



## 4. Approval Workflow and Audit History – Module 3

### Prompt
Implement the approval workflow. Add eligible approver lookup, approver assignment and reassignment, approval and rejection actions, mandatory rejection reasons, and bulk approval.
An approver must not approve their own requisition or approve an amount above their approval limit. Record every important action in an append-only audit history.

### What you got
The AI generated approval-related APIs, assignment logic, authorization checks, bulk approval functionality, and audit event recording.

### What you corrected
Enforced approval limits on the backend.
Prevented requesters from approving their own requisitions.
Made rejection reasons mandatory.
Ensured that bulk approval returns individual results instead of treating every request as successful when one action fails.
Preserved audit history rather than allowing existing events to be overwritten.



## 5. Purchase Ordering and Partial Receiving – Module 4

### Prompt
Implement the ordering and receiving workflow. Only approved requisitions should be eligible for ordering. Support partial receiving of line items and maintain a receipt history.
Prevent received quantities from exceeding ordered quantities. Mark a requisition as RECEIVED only when all its line items have been fully received. Use database transactions to maintain consistency.

## What you got
The AI generated order and receiving APIs, receipt records, receipt-line handling, transaction logic, and receiving history functionality.

## What you corrected
Reinforced the restriction that only APPROVED requisitions can be ordered.
Ensured that receiving is allowed only for ORDERED requisitions.
Added safeguards against receiving more than the ordered quantity.
Ensured that partial receipts do not prematurely change the requisition status to RECEIVED.
Improved consistency through transactional database operations and idempotency handling.



## 6. Dashboards, Analytics, Search and Export – Module 5

### Prompt
Implement requester and approver dashboards, analytics, requisition search and filtering, server-side pagination, sorting, and CSV export of open commitments.
Provide useful summary information such as approval statistics, commitment values, overdue requisitions, and weekly trends. Keep calculations and filtering on the backend.

### What you got
The AI generated dashboard and analytics endpoints, filtering and pagination logic, and CSV export functionality.

### What you corrected
Ensured that dashboard statistics were derived from database records rather than hardcoded values.
Kept search, filtering, sorting, and pagination on the server.
Restricted CSV export to open commitments.
Checked that requester and approver dashboards returned role-appropriate information.



## 7. Overdue Alerts and Final Business Rules – Module 6

### Prompt
Implement overdue delivery alerts for requisitions whose expected delivery date has passed and which are not fully received.
Allow approvers to dismiss alerts. However, if the needed-by date changes and later becomes overdue again, the alert should reappear. Maintain an audit trail for these actions and integrate the final business rules across the modules.

### What you got
The AI generated overdue alert APIs, alert dismissal records, due-date revision handling, and additional audit-history functionality.

### What you corrected
Ensured that dismissals were associated with a particular due-date revision.
Prevented a dismissed alert from remaining dismissed after a relevant due-date revision.
Added the required backend checks for overdue alert visibility.
Reviewed consistency between the alert logic, requisition lifecycle, and audit history.

