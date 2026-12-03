-- Module 4, step 1: the ORDERED / RECEIVED lifecycle statuses and their audit event types.
--
-- Kept in its own migration on purpose (same reason as 20261202000006): PostgreSQL does not allow a
-- newly added enum value to be used in the transaction that added it, and the next migration's
-- CHECK constraints reference these values. Existing rows are untouched.
ALTER TYPE "requisition_status" ADD VALUE 'ORDERED';
ALTER TYPE "requisition_status" ADD VALUE 'RECEIVED';
ALTER TYPE "audit_event_type" ADD VALUE 'ORDERED';
ALTER TYPE "audit_event_type" ADD VALUE 'RECEIVED';
