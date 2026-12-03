-- Module 6, step 2: complete audit timeline + overdue-delivery alert dismissals.
-- Additive: existing rows keep working (due_date_revision starts at 0, details is NULL), and the rewritten
-- audit CHECK accepts everything the old one accepted.

-- AlterTable: audit events get structured details and a deterministic insertion order.
ALTER TABLE "requisition_audit_events"
    ADD COLUMN "details" JSONB,
    ADD COLUMN "seq" SERIAL NOT NULL;
CREATE UNIQUE INDEX "requisition_audit_events_seq_key" ON "requisition_audit_events"("seq");

-- AlterTable: due-date revision counter (maintained by the trigger below, never by the application).
ALTER TABLE "requisitions" ADD COLUMN "due_date_revision" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "requisition_alert_dismissals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requisition_id" UUID NOT NULL,
    "due_date_revision" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "dismissed_by_id" UUID NOT NULL,
    "dismisser_name" VARCHAR(100) NOT NULL,
    "dismisser_role" "user_role" NOT NULL,
    "comment" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requisition_alert_dismissals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "requisition_alert_dismissals_requisition_id_due_date_revision_key"
    ON "requisition_alert_dismissals"("requisition_id", "due_date_revision");
CREATE INDEX "requisition_alert_dismissals_dismissed_by_id_idx" ON "requisition_alert_dismissals"("dismissed_by_id");

-- AddForeignKey (RESTRICT: neither users nor requisitions can vanish and take dismissal history with them)
ALTER TABLE "requisition_alert_dismissals" ADD CONSTRAINT "requisition_alert_dismissals_requisition_id_fkey"
    FOREIGN KEY ("requisition_id") REFERENCES "requisitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_alert_dismissals" ADD CONSTRAINT "requisition_alert_dismissals_dismissed_by_id_fkey"
    FOREIGN KEY ("dismissed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written integrity rules (Prisma cannot express CHECKs / triggers and ignores them when diffing).

-- Audit events: which transition each event type may record. Superset of the Module 4 rule.
ALTER TABLE "requisition_audit_events" DROP CONSTRAINT "requisition_audit_events_transition_chk";
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_transition_chk"
    CHECK (
        ("event_type" = 'CREATED' AND "previous_status" = 'DRAFT' AND "new_status" = 'DRAFT')
        OR ("event_type" = 'EDITED' AND "previous_status" = 'DRAFT' AND "new_status" = 'DRAFT')
        OR ("event_type" = 'SUBMITTED' AND "previous_status" = 'DRAFT' AND "new_status" = 'SUBMITTED')
        OR ("event_type" = 'APPROVER_ASSIGNED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'SUBMITTED' AND "assigned_approver_id" IS NOT NULL)
        OR ("event_type" = 'APPROVED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'APPROVED')
        OR ("event_type" = 'REJECTED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'REJECTED')
        OR ("event_type" = 'ORDERED' AND "previous_status" = 'APPROVED' AND "new_status" = 'ORDERED')
        OR ("event_type" IN ('PARTIALLY_RECEIVED', 'DELIVERY_DATE_CHANGED', 'ALERT_DISMISSED') AND "previous_status" = 'ORDERED' AND "new_status" = 'ORDERED')
        OR ("event_type" = 'RECEIVED' AND "previous_status" = 'ORDERED' AND "new_status" = 'RECEIVED')
    );
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_details_object_chk"
    CHECK ("details" IS NULL OR jsonb_typeof("details") = 'object');

-- Separation of duties at the database level: nobody can ever be recorded as having decided their own
-- requisition. NOT VALID: enforced for every new / changed row, without re-checking (and possibly failing on)
-- rows written before this migration. (The matching rule for the ASSIGNED approver stays in the service only:
-- Module 3 tests deliberately model legacy approver-owned rows that are assigned to their owner.)
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_decider_not_requester_chk"
    CHECK ("decided_by_id" IS DISTINCT FROM "requester_id") NOT VALID;

-- Alert dismissals: only approvers, never a blank comment.
ALTER TABLE "requisition_alert_dismissals" ADD CONSTRAINT "requisition_alert_dismissals_role_chk"
    CHECK ("dismisser_role" = 'APPROVER');
ALTER TABLE "requisition_alert_dismissals" ADD CONSTRAINT "requisition_alert_dismissals_comment_not_blank_chk"
    CHECK ("comment" IS NULL OR char_length(btrim("comment")) >= 1);
ALTER TABLE "requisition_alert_dismissals" ADD CONSTRAINT "requisition_alert_dismissals_revision_chk"
    CHECK ("due_date_revision" >= 0);

-- due_date_revision: moves forward exactly when needed_by or expected_delivery_date changes, whichever code
-- path (API, script, SQL console) made the change, and can never be set or rewound directly.
CREATE FUNCTION "requisitions_bump_due_date_revision"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."needed_by" IS DISTINCT FROM OLD."needed_by"
       OR NEW."expected_delivery_date" IS DISTINCT FROM OLD."expected_delivery_date" THEN
        NEW."due_date_revision" := OLD."due_date_revision" + 1;
    ELSE
        NEW."due_date_revision" := OLD."due_date_revision";
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "requisitions_due_date_revision_trg"
    BEFORE UPDATE ON "requisitions"
    FOR EACH ROW EXECUTE FUNCTION "requisitions_bump_due_date_revision"();

-- Dismissals are append-only (same pattern as the audit and receiving tables).
CREATE FUNCTION "requisition_alert_dismissals_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- Default error code on purpose (see requisition_audit_events_immutable).
    RAISE EXCEPTION 'requisition_alert_dismissals is append-only: % is not allowed', TG_OP;
END;
$$;

CREATE TRIGGER "requisition_alert_dismissals_no_update_delete"
    BEFORE UPDATE OR DELETE ON "requisition_alert_dismissals"
    FOR EACH ROW EXECUTE FUNCTION "requisition_alert_dismissals_immutable"();

-- Defence in depth: a dismissal can only be written for an ORDERED requisition, for its CURRENT due-date
-- revision, even if some future code path forgets the service-level checks.
CREATE FUNCTION "requisition_alert_dismissals_require_current"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    current_status "requisition_status";
    current_revision INTEGER;
BEGIN
    SELECT "status", "due_date_revision" INTO current_status, current_revision
    FROM "requisitions" WHERE "id" = NEW."requisition_id";
    IF current_status IS DISTINCT FROM 'ORDERED' THEN
        RAISE EXCEPTION 'an alert can only be dismissed for an ORDERED requisition (status is %)', current_status;
    END IF;
    IF current_revision IS DISTINCT FROM NEW."due_date_revision" THEN
        RAISE EXCEPTION 'stale dismissal: due_date_revision is % but the requisition is at %', NEW."due_date_revision", current_revision;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "requisition_alert_dismissals_require_current_trg"
    BEFORE INSERT ON "requisition_alert_dismissals"
    FOR EACH ROW EXECUTE FUNCTION "requisition_alert_dismissals_require_current"();

-- Same lock-down as the other tables (see 20261202000001 / 20261202000004 / 20261202000007 / 20261202000009).
ALTER TABLE "requisition_alert_dismissals" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "requisition_alert_dismissals" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "requisition_alert_dismissals" FROM authenticated;
  END IF;
END
$$;

-- Backfill: requisitions that existed before Module 6 get the lifecycle events they could not have recorded
-- (creation, submission, and every delivery that was not the final one; the final one already has its RECEIVED
-- event). Marked "backfilled" and timestamped with the original moment, so the timeline reads correctly.
-- Edits of old drafts were never recorded and cannot be reconstructed.
INSERT INTO "requisition_audit_events"
    ("requisition_id", "event_type", "actor_id", "actor_name", "actor_role", "previous_status", "new_status", "details", "created_at")
SELECT r."id", 'CREATED', r."requester_id", u."name", u."role", 'DRAFT', 'DRAFT',
       jsonb_build_object('backfilled', true), r."created_at"
FROM "requisitions" r JOIN "users" u ON u."id" = r."requester_id";

INSERT INTO "requisition_audit_events"
    ("requisition_id", "event_type", "actor_id", "actor_name", "actor_role", "previous_status", "new_status", "details", "created_at")
SELECT r."id", 'SUBMITTED', r."requester_id", u."name", u."role", 'DRAFT', 'SUBMITTED',
       jsonb_build_object('backfilled', true), r."submitted_at"
FROM "requisitions" r JOIN "users" u ON u."id" = r."requester_id"
WHERE r."submitted_at" IS NOT NULL;

INSERT INTO "requisition_audit_events"
    ("requisition_id", "event_type", "actor_id", "actor_name", "actor_role", "previous_status", "new_status", "comment", "details", "created_at")
SELECT rc."requisition_id", 'PARTIALLY_RECEIVED', rc."received_by_id", rc."receiver_name", rc."receiver_role", 'ORDERED', 'ORDERED', rc."comment",
       jsonb_build_object(
           'backfilled', true,
           'receiptId', rc."id",
           'receivedAt', to_char(rc."received_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
           'lines', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                          'lineItemId', l."line_item_id", 'lineNumber', li."line_number",
                          'itemName', li."item_name", 'quantity', to_jsonb(l."quantity")) ORDER BY li."line_number")
               FROM "requisition_receipt_lines" l JOIN "requisition_line_items" li ON li."id" = l."line_item_id"
               WHERE l."receipt_id" = rc."id"), '[]'::jsonb)),
       rc."created_at"
FROM (
    SELECT x.*, row_number() OVER (PARTITION BY x."requisition_id" ORDER BY x."created_at" DESC, x."id" DESC) AS rn
    FROM "requisition_receipts" x
) rc
JOIN "requisitions" r ON r."id" = rc."requisition_id"
WHERE NOT (r."status" = 'RECEIVED' AND rc.rn = 1);
