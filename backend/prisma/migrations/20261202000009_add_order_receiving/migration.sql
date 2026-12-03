-- Module 4, step 2: order metadata, received quantities and the append-only receiving ledger.
-- Additive only: every new column is NULL / 0 for existing rows, and the rewritten CHECK
-- constraints accept everything the old ones accepted.

-- AlterTable: order metadata on the requisition
ALTER TABLE "requisitions"
    ADD COLUMN "ordered_at" TIMESTAMPTZ(3),
    ADD COLUMN "ordered_by_id" UUID,
    ADD COLUMN "purchase_order_number" VARCHAR(100),
    ADD COLUMN "expected_delivery_date" DATE,
    ADD COLUMN "order_notes" VARCHAR(1000),
    ADD COLUMN "received_at" TIMESTAMPTZ(3);

-- AlterTable: running received total per line item
ALTER TABLE "requisition_line_items"
    ADD COLUMN "received_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0;

-- A line item id is already unique; this makes (id, requisition_id) a legal foreign-key target.
CREATE UNIQUE INDEX "requisition_line_items_id_requisition_id_key" ON "requisition_line_items"("id", "requisition_id");

-- CreateTable
CREATE TABLE "requisition_receipts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requisition_id" UUID NOT NULL,
    "received_by_id" UUID NOT NULL,
    "receiver_name" VARCHAR(100) NOT NULL,
    "receiver_role" "user_role" NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "comment" VARCHAR(1000),
    "idempotency_key" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requisition_receipts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "requisition_receipt_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "receipt_id" UUID NOT NULL,
    "requisition_id" UUID NOT NULL,
    "line_item_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "comment" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requisition_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "requisitions_ordered_by_id_idx" ON "requisitions"("ordered_by_id");
-- NULL idempotency keys never collide (PostgreSQL treats NULLs as distinct in unique indexes).
CREATE UNIQUE INDEX "requisition_receipts_requisition_id_idempotency_key_key" ON "requisition_receipts"("requisition_id", "idempotency_key");
CREATE UNIQUE INDEX "requisition_receipts_id_requisition_id_key" ON "requisition_receipts"("id", "requisition_id");
CREATE INDEX "requisition_receipts_requisition_id_created_at_idx" ON "requisition_receipts"("requisition_id", "created_at");
CREATE UNIQUE INDEX "requisition_receipt_lines_receipt_id_line_item_id_key" ON "requisition_receipt_lines"("receipt_id", "line_item_id");
CREATE INDEX "requisition_receipt_lines_line_item_id_idx" ON "requisition_receipt_lines"("line_item_id");

-- AddForeignKey (RESTRICT everywhere: nothing can vanish and take receiving history with it)
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_ordered_by_id_fkey"
    FOREIGN KEY ("ordered_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_receipts" ADD CONSTRAINT "requisition_receipts_requisition_id_fkey"
    FOREIGN KEY ("requisition_id") REFERENCES "requisitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_receipts" ADD CONSTRAINT "requisition_receipts_received_by_id_fkey"
    FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Composite keys: a receipt line's receipt and line item must belong to the SAME requisition.
ALTER TABLE "requisition_receipt_lines" ADD CONSTRAINT "requisition_receipt_lines_receipt_id_requisition_id_fkey"
    FOREIGN KEY ("receipt_id", "requisition_id") REFERENCES "requisition_receipts"("id", "requisition_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_receipt_lines" ADD CONSTRAINT "requisition_receipt_lines_line_item_id_requisition_id_fkey"
    FOREIGN KEY ("line_item_id", "requisition_id") REFERENCES "requisition_line_items"("id", "requisition_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written integrity rules (Prisma cannot express CHECKs / triggers and ignores them when diffing).

-- A final decision carries who decided and when. ORDERED / RECEIVED requisitions were approved first,
-- so they keep that metadata. (Replaces the Module 3 constraint of the same name; the old rule is a
-- strict subset of this one.)
ALTER TABLE "requisitions" DROP CONSTRAINT "requisitions_decision_state_chk";
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_decision_state_chk"
    CHECK (
        ("status" IN ('APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED') AND "decided_at" IS NOT NULL AND "decided_by_id" IS NOT NULL)
        OR
        ("status" IN ('DRAFT', 'SUBMITTED') AND "decided_at" IS NULL AND "decided_by_id" IS NULL AND "decision_comment" IS NULL)
    );

-- Order metadata exists exactly when the requisition has been ordered (ORDERED or RECEIVED).
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_order_state_chk"
    CHECK (
        ("status" IN ('ORDERED', 'RECEIVED') AND "ordered_at" IS NOT NULL AND "ordered_by_id" IS NOT NULL)
        OR
        ("status" NOT IN ('ORDERED', 'RECEIVED')
            AND "ordered_at" IS NULL AND "ordered_by_id" IS NULL
            AND "purchase_order_number" IS NULL AND "expected_delivery_date" IS NULL AND "order_notes" IS NULL)
    );

-- received_at is set exactly when the status is RECEIVED.
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_received_state_chk"
    CHECK (("status" = 'RECEIVED') = ("received_at" IS NOT NULL));

-- Over-receiving is impossible at the database level, whatever the application does.
ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_received_quantity_chk"
    CHECK ("received_quantity" >= 0 AND "received_quantity" <= "quantity");

ALTER TABLE "requisition_receipt_lines" ADD CONSTRAINT "requisition_receipt_lines_quantity_positive_chk"
    CHECK ("quantity" > 0);
ALTER TABLE "requisition_receipts" ADD CONSTRAINT "requisition_receipts_comment_not_blank_chk"
    CHECK ("comment" IS NULL OR char_length(btrim("comment")) >= 1);
ALTER TABLE "requisition_receipt_lines" ADD CONSTRAINT "requisition_receipt_lines_comment_not_blank_chk"
    CHECK ("comment" IS NULL OR char_length(btrim("comment")) >= 1);
ALTER TABLE "requisition_receipts" ADD CONSTRAINT "requisition_receipts_idempotency_key_not_blank_chk"
    CHECK ("idempotency_key" IS NULL OR char_length(btrim("idempotency_key")) >= 1);

-- Audit events: ORDERED is APPROVED -> ORDERED; RECEIVED is ORDERED -> RECEIVED (the system-driven
-- completion, attributed to whoever recorded the final delivery).
ALTER TABLE "requisition_audit_events" DROP CONSTRAINT "requisition_audit_events_transition_chk";
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_transition_chk"
    CHECK (
        ("event_type" = 'APPROVER_ASSIGNED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'SUBMITTED' AND "assigned_approver_id" IS NOT NULL)
        OR ("event_type" = 'APPROVED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'APPROVED')
        OR ("event_type" = 'REJECTED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'REJECTED')
        OR ("event_type" = 'ORDERED' AND "previous_status" = 'APPROVED' AND "new_status" = 'ORDERED')
        OR ("event_type" = 'RECEIVED' AND "previous_status" = 'ORDERED' AND "new_status" = 'RECEIVED')
    );

-- Receiving history is append-only: any UPDATE or DELETE fails, whoever runs it (including this API's
-- own database role). TRUNCATE is deliberately not blocked: it is an operator / test-reset action.
CREATE FUNCTION "requisition_receiving_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- Default error code on purpose (see requisition_audit_events_immutable).
    RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE TRIGGER "requisition_receipts_no_update_delete"
    BEFORE UPDATE OR DELETE ON "requisition_receipts"
    FOR EACH ROW EXECUTE FUNCTION "requisition_receiving_immutable"();
CREATE TRIGGER "requisition_receipt_lines_no_update_delete"
    BEFORE UPDATE OR DELETE ON "requisition_receipt_lines"
    FOR EACH ROW EXECUTE FUNCTION "requisition_receiving_immutable"();

-- Defence in depth: a delivery can only be recorded against an ORDERED requisition, even if some
-- future code path forgets the service-level check.
CREATE FUNCTION "requisition_receipts_require_ordered"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    current_status "requisition_status";
BEGIN
    SELECT "status" INTO current_status FROM "requisitions" WHERE "id" = NEW."requisition_id";
    IF current_status IS DISTINCT FROM 'ORDERED' THEN
        RAISE EXCEPTION 'receiving can only be recorded against an ORDERED requisition (status is %)', current_status;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "requisition_receipts_require_ordered_trg"
    BEFORE INSERT ON "requisition_receipts"
    FOR EACH ROW EXECUTE FUNCTION "requisition_receipts_require_ordered"();

-- Same lock-down as the other tables (see 20261202000001 / 20261202000004 / 20261202000007).
ALTER TABLE "requisition_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "requisition_receipt_lines" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "requisition_receipts" FROM anon;
    REVOKE ALL ON TABLE "requisition_receipt_lines" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "requisition_receipts" FROM authenticated;
    REVOKE ALL ON TABLE "requisition_receipt_lines" FROM authenticated;
  END IF;
END
$$;
