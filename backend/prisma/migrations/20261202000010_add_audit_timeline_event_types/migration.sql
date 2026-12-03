-- Module 6, step 1: new audit event types for the complete requisition timeline.
-- Separate file on purpose: PostgreSQL cannot use a new enum value in the transaction that adds it,
-- and the next migration's CHECK constraint and backfill reference these values.
ALTER TYPE "audit_event_type" ADD VALUE 'CREATED';
ALTER TYPE "audit_event_type" ADD VALUE 'EDITED';
ALTER TYPE "audit_event_type" ADD VALUE 'SUBMITTED';
ALTER TYPE "audit_event_type" ADD VALUE 'PARTIALLY_RECEIVED';
ALTER TYPE "audit_event_type" ADD VALUE 'DELIVERY_DATE_CHANGED';
ALTER TYPE "audit_event_type" ADD VALUE 'ALERT_DISMISSED';
