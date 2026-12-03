-- Module 3, step 1: the final decision statuses.
--
-- Kept in its own migration on purpose: PostgreSQL does not allow a newly added enum value to be
-- used in the same transaction that added it, and the next migration's CHECK constraints
-- reference 'APPROVED' / 'REJECTED'. Existing rows are untouched (DRAFT / SUBMITTED stay as they are).
ALTER TYPE "requisition_status" ADD VALUE 'APPROVED';
ALTER TYPE "requisition_status" ADD VALUE 'REJECTED';
