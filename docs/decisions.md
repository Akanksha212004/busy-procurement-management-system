# Decisions

Log the decisions that actually shaped this codebase — the ones where a real alternative existed and
you picked one. At least five entries. For each: what you chose, what you rejected, and why. At least
one entry must be a decision you later reversed — say what changed your mind. It can be any entry
below, not necessarily the last one; add a **Later reversed:** line to whichever one it is.

## Decision 1
### Modular Monolith Instead of Microservices

- **Chose:**A modular monolithic backend using Node.js, Express.js, and TypeScript, with separate modules for authentication, requisitions, approvals, receiving, analytics, and alerts.
- **Rejected:**A microservices architecture with independently deployed services.
- **Why:**All modules share the same database and are closely connected through the requisition lifecycle. A modular monolith makes development, testing, deployment, and maintenance simpler while keeping the code organized.


## Decision 2
### JWT in HttpOnly Cookies Instead of Local Storage

- **Chose:**JWT-based authentication using HttpOnly cookies, with bcrypt for password hashing.
- **Rejected:**Storing authentication tokens in localStorage or sessionStorage.
- **Why:**HttpOnly cookies prevent client-side JavaScript from directly reading the authentication token. This provides better protection against token theft through certain XSS attacks. The backend also controls authentication and authorization.


## Decision 3
### PostgreSQL with Prisma Instead of MongoDB

- **Chose:**PostgreSQL as the relational database and Prisma ORM for database operations.
- **Rejected:**MongoDB or a document-based database.
- **Why:**The system contains strongly related entities such as users, requisitions, line items, approvals, receipts, and audit events. PostgreSQL provides relational constraints and transactional support, which are important for maintaining consistency in procurement workflows.


## Decision 4
### Server-Side Decimal Calculations Instead of Frontend Calculations

- **Chose:**Calculating requisition totals and line-item amounts on the backend using decimal-safe arithmetic.
- **Rejected:**Trusting totals calculated and submitted by the frontend using ordinary JavaScript numbers.
- **Why:**Financial values must remain accurate, and frontend data can be manipulated. Server-side calculations ensure that the stored requisition amount is based on validated quantities and unit prices rather than untrusted client-submitted totals.


## Decision 5
### Append-Only Audit History Instead of Overwriting Previous Records

- **Chose:**Maintaining separate audit events for important requisition actions, including submission, assignment, approval, rejection, ordering, and receiving.
- **Rejected:**Updating a single history or status record and losing previous action details.
- **Why:**Procurement workflows require traceability. An append-only audit history preserves who performed an action, what changed, and when it happened. Database-level protections help prevent existing audit records from being modified or deleted.


## Decision 6
### Requisition Status Naming – A Decision Later Reversed

- **Chose:**The final lifecycle uses SUBMITTED as the status after a requester submits a requisition.
-**Rejected:** Keeping PENDING_APPROVAL as the status name.
-**Why:**During the initial design, PENDING_APPROVAL was considered to describe a requisition waiting for approval. However, SUBMITTED better represents the requester's action and keeps the lifecycle terminology consistent with the overall workflow: DRAFT → SUBMITTED → APPROVED/REJECTED → ORDERED → RECEIVED.
