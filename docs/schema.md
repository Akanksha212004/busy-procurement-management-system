# Schema

Answer each of these, in your own words.

- Table by table: what columns and types does each one have?

## 1. Users (`users`)

This table stores the application's user accounts and role information.

- `id`: UUID – Primary key.
- `name`: VARCHAR(100) – User's name.
- `email`: VARCHAR(254) – Unique email address.
- `password_hash`: VARCHAR(100) – Hashed password.
- `role`: ENUM (`REQUESTER`, `APPROVER`) – User role.
- `department`: VARCHAR(100) – User's department.
- `approval_limit`: DECIMAL(14,2), nullable – Maximum amount an approver can approve.
- `created_at`: TIMESTAMPTZ(3) – Account creation time.
- `updated_at`: TIMESTAMPTZ(3) – Last update time.

## 2. Requisitions (`requisitions`)

This table stores the main purchase requisition details and its workflow status.

- `id`: UUID – Primary key.
- `number`: INTEGER – Unique, automatically generated requisition number.
- `title`: VARCHAR(150) – Requisition title.
- `description`: VARCHAR(2000) – Requisition description.
- `department`: VARCHAR(100) – Department raising the request.
- `vendor_name`: VARCHAR(150) – Supplier name.
- `priority`: ENUM (`LOW`, `MEDIUM`, `HIGH`, `URGENT`) – Requisition priority.
- `status`: ENUM (`DRAFT`, `SUBMITTED`, `APPROVED`, `REJECTED`, `ORDERED`, `RECEIVED`) – Current workflow status.
- `needed_by`: DATE, nullable – Requested delivery date.
- `total_amount`: DECIMAL(14,2) – Total requisition amount.
- `requester_id`: UUID – Reference to the requesting user.
- `submitted_at`: TIMESTAMPTZ(3), nullable – Submission timestamp.
- `assigned_approver_id`: UUID, nullable – Assigned approver.
- `assigned_at`: TIMESTAMPTZ(3), nullable – Assignment timestamp.
- `decided_at`: TIMESTAMPTZ(3), nullable – Approval or rejection timestamp.
- `decided_by_id`: UUID, nullable – User who made the decision.
- `decision_comment`: VARCHAR(1000), nullable – Approval comment or rejection reason.
- `ordered_at`: TIMESTAMPTZ(3), nullable – Ordering timestamp.
- `ordered_by_id`: UUID, nullable – User who placed the order.
- `purchase_order_number`: VARCHAR(100), nullable – Purchase order reference.
- `expected_delivery_date`: DATE, nullable – Expected vendor delivery date.
- `order_notes`: VARCHAR(1000), nullable – Additional order notes.
- `received_at`: TIMESTAMPTZ(3), nullable – Completion of receiving.
- `archived_at`: TIMESTAMPTZ(3), nullable – Archive timestamp.
- `due_date_revision`: INTEGER – Revision counter for delivery-date changes.
- `created_at`: TIMESTAMPTZ(3) – Creation timestamp.
- `updated_at`: TIMESTAMPTZ(3) – Last update timestamp.

## 3. Requisition Line Items (`requisition_line_items`)

This table stores the individual products or items belonging to a requisition.

- `id`: UUID – Primary key.
- `requisition_id`: UUID – Reference to the parent requisition.
- `line_number`: INTEGER – Position of the item within the requisition.
- `item_name`: VARCHAR(255) – Product or item name.
- `description`: VARCHAR(255) – Additional item details.
- `quantity`: DECIMAL(12,3) – Required quantity.
- `unit`: VARCHAR(20) – Unit of measurement.
- `unit_price`: DECIMAL(14,2) – Price per unit.
- `line_total`: DECIMAL(14,2) – Calculated line-item total.
- `received_quantity`: DECIMAL(12,3) – Total quantity received so far.
- `created_at`: TIMESTAMPTZ(3) – Creation timestamp.
- `updated_at`: TIMESTAMPTZ(3) – Last update timestamp.

## 4. Requisition Audit Events (`requisition_audit_events`)

This table maintains a permanent history of important actions performed on requisitions.

- `id`: UUID – Primary key.
- `requisition_id`: UUID – Reference to the requisition.
- `event_type`: ENUM – Type of action, such as CREATED, SUBMITTED, APPROVED, REJECTED, ORDERED, RECEIVED, or ALERT_DISMISSED.
- `actor_id`: UUID – User who performed the action.
- `actor_name`: VARCHAR(100) – Snapshot of the user's name.
- `actor_role`: ENUM (`REQUESTER`, `APPROVER`) – Snapshot of the user's role.
- `previous_status`: ENUM – Previous requisition status.
- `new_status`: ENUM – New requisition status.
- `comment`: VARCHAR(1000), nullable – Related comment or rejection reason.
- `assigned_approver_id`: UUID, nullable – Newly assigned approver.
- `previous_assigned_approver_id`: UUID, nullable – Previously assigned approver.
- `details`: JSON, nullable – Additional structured event information.
- `seq`: INTEGER – Unique, automatically generated event sequence.
- `created_at`: TIMESTAMPTZ(3) – Event timestamp.

## 5. Requisition Receipts (`requisition_receipts`)

This table stores individual delivery or receiving records against a requisition.

- `id`: UUID – Primary key.
- `requisition_id`: UUID – Reference to the requisition.
- `received_by_id`: UUID – User who recorded the delivery.
- `receiver_name`: VARCHAR(100) – Snapshot of the receiver's name.
- `receiver_role`: ENUM (`REQUESTER`, `APPROVER`) – Snapshot of the receiver's role.
- `received_at`: TIMESTAMPTZ(3) – Actual delivery time.
- `comment`: VARCHAR(1000), nullable – Receiving notes.
- `idempotency_key`: VARCHAR(100), nullable – Prevents duplicate receiving requests.
- `created_at`: TIMESTAMPTZ(3) – Record creation timestamp.

## 6. Requisition Receipt Lines (`requisition_receipt_lines`)

This table stores the quantities of individual line items received in each delivery.

- `id`: UUID – Primary key.
- `receipt_id`: UUID – Reference to the receipt.
- `requisition_id`: UUID – Reference to the parent requisition.
- `line_item_id`: UUID – Reference to the requisition line item.
- `quantity`: DECIMAL(12,3) – Quantity received in that delivery.
- `comment`: VARCHAR(500), nullable – Line-specific receiving notes.
- `created_at`: TIMESTAMPTZ(3) – Record creation timestamp.

## 7. Requisition Alert Dismissals (`requisition_alert_dismissals`)

This table records when an approver dismisses an overdue-delivery alert.

- `id`: UUID – Primary key.
- `requisition_id`: UUID – Reference to the requisition.
- `due_date_revision`: INTEGER – Delivery-date revision at the time of dismissal.
- `due_date`: DATE – Effective overdue date when the alert was dismissed.
- `dismissed_by_id`: UUID – User who dismissed the alert.
- `dismisser_name`: VARCHAR(100) – Snapshot of the user's name.
- `dismisser_role`: ENUM (`REQUESTER`, `APPROVER`) – Snapshot of the user's role.
- `comment`: VARCHAR(500), nullable – Optional dismissal comment.
- `created_at`: TIMESTAMPTZ(3) – Dismissal timestamp.

The schema uses UUIDs for primary identifiers, ENUMs for controlled values, DECIMAL for financial amounts and quantities, DATE for calendar dates, and TIMESTAMPTZ for timestamps. This helps maintain consistent data types and reliable calculations throughout the application.


- Which relationships are one-to-many, and which are many-to-many?

The database mainly uses one-to-many relationships to represent users, requisitions, line items, approvals, receipts, and audit records.

**One-to-Many Relationships:**

1. **User → Requisition:** One requester can create multiple requisitions, but each requisition has one requester.
2. **User → Assigned Requisitions:** One approver can be assigned multiple requisitions, while each requisition has at most one currently assigned approver.
3. **User → Decided Requisitions:** One approver can approve or reject multiple requisitions.
4. **User → Audit Events:** One user can generate multiple audit events.
5. **User → Receipts:** One user can record multiple receipts.
6. **User → Alert Dismissals:** One approver can dismiss multiple overdue alerts.
7. **Requisition → Line Items:** One requisition can contain multiple line items, but each line item belongs to one requisition.
8. **Requisition → Audit Events:** One requisition can have multiple audit events.
9. **Requisition → Receipts:** One requisition can have multiple receiving records because partial receiving is supported.
10. **Requisition → Alert Dismissals:** One requisition can have multiple alert dismissal records across different due-date revisions.
11. **Receipt → Receipt Lines:** One receipt can contain multiple receipt lines.
12. **Line Item → Receipt Lines:** One line item can appear in multiple receipt records when it is received in multiple deliveries.

**Many-to-Many Relationship:**

There is an indirect many-to-many relationship between requisitions and line-item products across receiving records. A requisition can have multiple receipts, and each receipt can contain multiple line items.

This relationship is implemented through the `RequisitionReceiptLine` table, which acts as a junction table between `RequisitionReceipt` and `RequisitionLineItem`.

There is no direct many-to-many relation declared in the Prisma schema. Instead, the junction table is explicitly modelled because each receiving entry needs additional information, such as received quantity and comments.

This structure supports partial deliveries while maintaining a clear record of which items were received in each delivery.



- Which constraints are enforced by the database, and which by application code — and why did you draw the line there?

The system uses both database-level constraints and application-level validation to maintain data integrity and enforce business rules.

**Database-level constraints:**

PostgreSQL enforces rules that must remain valid regardless of which part of the application accesses the database. These include:

- Primary keys and unique constraints for user IDs, email addresses, requisition numbers, and other unique records.
- Foreign key constraints to maintain valid relationships between users, requisitions, line items, receipts, and audit records.
- CHECK constraints to ensure that user names are valid, emails are stored in lowercase, approval limits are non-negative, and approval limits are present for APPROVER accounts but NULL for REQUESTER accounts.
- Quantity and financial constraints, such as positive line-item quantities, non-negative prices, valid line totals, and received quantities not exceeding ordered quantities.
- Status consistency constraints, such as requiring decision metadata for approved or rejected requisitions and preventing invalid assignment states.
- Rejection reason constraints to ensure that rejected requisitions have a meaningful reason.
- Database triggers that prevent modification or deletion of audit events and receipt records.
- A due-date revision trigger that automatically updates the revision whenever relevant delivery dates change.

**Application-level constraints:**

The backend handles business rules that require checking the authenticated user, current workflow, or multiple related records. These include:

- Preventing a requester from approving their own requisition.
- Ensuring that only the assigned and eligible approver can approve or reject a requisition.
- Checking that the requisition amount does not exceed the approver's approval limit.
- Enforcing valid lifecycle transitions, such as allowing ordering only after approval and receiving only after ordering.
- Validating user permissions for editing, archiving, restoring, and accessing requisitions.
- Ensuring that a requisition becomes RECEIVED only when all its line items have been fully received.
- Validating incoming API data using Zod before processing it.

**Why I divided the responsibilities this way:**

I placed fundamental data-integrity rules in PostgreSQL because they must be protected even if data is inserted or updated outside the normal API flow. Application-specific rules remain in the backend because they depend on the authenticated user, authorization, workflow state, and business context.

Using both layers provides defense in depth: the backend controls what users are allowed to do, while the database protects the consistency and integrity of stored data.


- What did you deliberately denormalise?

I deliberately denormalised a few fields in the database to preserve historical information and improve data consistency.

The main example is the audit history. In the `RequisitionAuditEvent` table, I store `actorName` and `actorRole` along with `actorId`. Similarly, the `RequisitionReceipt` table stores `receiverName` and `receiverRole`, and the `RequisitionAlertDismissal` table stores `dismisserName` and `dismisserRole`.

These fields duplicate information available in the `User` table, but they act as snapshots of the user's details at the time an action was performed. This ensures that historical records remain meaningful even if a user's name or role changes later.

I also store `totalAmount` in the `Requisition` table and `lineTotal` and `receivedQuantity` in the `RequisitionLineItem` table. These are derived or accumulated values, but storing them avoids recalculating them repeatedly when displaying requisition summaries and receiving progress. The backend updates these values as part of the relevant operations.

Finally, `requisitionId` is stored in the `RequisitionReceiptLine` table alongside `receiptId` and `lineItemId`. Although it can be derived through the related records, storing it allows composite foreign keys to ensure that a receipt and its line item belong to the same requisition.

I accepted this limited duplication because it supports historical accuracy, efficient queries, and stronger database integrity. The backend and database constraints ensure that duplicated values remain consistent.


- What would break first if this had 100x the data?

If the system had 100 times more data and users, I would expect database query performance to become the first major challenge. As the number of requisitions, line items, audit events, and receipts increases, dashboard summaries, analytics, search, and filtering could become slower.

The audit history table could grow particularly quickly because every important workflow action creates a new record. Queries that retrieve complete histories or calculate analytics over large datasets may require more time and resources.

Database connections and concurrent transactions could also become bottlenecks, especially when multiple users are approving requisitions or recording receipts simultaneously.

To handle this growth, I would introduce better indexing based on frequently used filters, optimize database queries, use caching for frequently accessed dashboard data, and consider partitioning large audit and history tables. I would also introduce background jobs for expensive analytics and reporting operations.

On the backend, I would monitor API response times, database query performance, and connection usage to identify bottlenecks before they affect users.

The current architecture provides a reasonable foundation, but scaling it to 100 times the data would require performance testing and optimization rather than simply increasing server resources.