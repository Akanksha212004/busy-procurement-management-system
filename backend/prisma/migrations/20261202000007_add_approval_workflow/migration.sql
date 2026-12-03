-- Module 3, step 2: approver assignment, decision metadata and the append-only audit history.
-- Additive only: existing requisitions keep working (all new columns are NULL for them).

-- CreateEnum
CREATE TYPE "audit_event_type" AS ENUM ('APPROVER_ASSIGNED', 'APPROVED', 'REJECTED');

-- AlterTable: assignment + decision metadata
ALTER TABLE "requisitions"
    ADD COLUMN "assigned_approver_id" UUID,
    ADD COLUMN "assigned_at" TIMESTAMPTZ(3),
    ADD COLUMN "decided_at" TIMESTAMPTZ(3),
    ADD COLUMN "decided_by_id" UUID,
    ADD COLUMN "decision_comment" VARCHAR(1000);

-- CreateTable
CREATE TABLE "requisition_audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requisition_id" UUID NOT NULL,
    "event_type" "audit_event_type" NOT NULL,
    "actor_id" UUID NOT NULL,
    "actor_name" VARCHAR(100) NOT NULL,
    "actor_role" "user_role" NOT NULL,
    "previous_status" "requisition_status" NOT NULL,
    "new_status" "requisition_status" NOT NULL,
    "comment" VARCHAR(1000),
    "assigned_approver_id" UUID,
    "previous_assigned_approver_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requisition_audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "requisitions_assigned_approver_id_idx" ON "requisitions"("assigned_approver_id");
CREATE INDEX "requisition_audit_events_requisition_id_created_at_idx" ON "requisition_audit_events"("requisition_id", "created_at");

-- AddForeignKey (RESTRICT everywhere: neither users nor requisitions can vanish and take history with them)
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_assigned_approver_id_fkey"
    FOREIGN KEY ("assigned_approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_decided_by_id_fkey"
    FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_requisition_id_fkey"
    FOREIGN KEY ("requisition_id") REFERENCES "requisitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_actor_id_fkey"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_assigned_approver_id_fkey"
    FOREIGN KEY ("assigned_approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_previous_assigned_approver_id_fkey"
    FOREIGN KEY ("previous_assigned_approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written integrity rules (Prisma cannot express CHECKs / triggers and ignores them when diffing).

-- A draft has no approver. (Module 2's requisitions_submitted_state_chk already ties submitted_at
-- and a positive total to every non-DRAFT status, which now includes APPROVED / REJECTED.)
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_assignment_state_chk"
    CHECK ("status" <> 'DRAFT' OR ("assigned_approver_id" IS NULL AND "assigned_at" IS NULL));

-- assigned_approver_id and assigned_at always travel together.
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_assignment_pair_chk"
    CHECK (("assigned_approver_id" IS NULL) = ("assigned_at" IS NULL));

-- A final status carries who decided and when, and only a final status does.
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_decision_state_chk"
    CHECK (
        ("status" IN ('APPROVED', 'REJECTED') AND "decided_at" IS NOT NULL AND "decided_by_id" IS NOT NULL)
        OR
        ("status" IN ('DRAFT', 'SUBMITTED') AND "decided_at" IS NULL AND "decided_by_id" IS NULL AND "decision_comment" IS NULL)
    );

-- A rejection always has a real reason. COALESCE matters: a NULL reason would make the bare
-- comparison NULL, and a CHECK treats NULL as "passed", which would let an empty rejection through.
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_rejection_reason_chk"
    CHECK ("status" <> 'REJECTED' OR COALESCE(char_length(btrim("decision_comment")), 0) >= 3);

-- Audit event shape: which transition each event type may record, and the mandatory rejection reason.
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_transition_chk"
    CHECK (
        ("event_type" = 'APPROVER_ASSIGNED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'SUBMITTED' AND "assigned_approver_id" IS NOT NULL)
        OR ("event_type" = 'APPROVED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'APPROVED')
        OR ("event_type" = 'REJECTED' AND "previous_status" = 'SUBMITTED' AND "new_status" = 'REJECTED')
    );
ALTER TABLE "requisition_audit_events" ADD CONSTRAINT "requisition_audit_events_rejection_reason_chk"
    CHECK ("event_type" <> 'REJECTED' OR COALESCE(char_length(btrim("comment")), 0) >= 3);

-- Audit history is append-only. Row-level trigger: any UPDATE or DELETE fails, whoever runs it
-- (including this API's own database role). TRUNCATE is deliberately not blocked here: it is an
-- operator / test-reset action, not something the application can do.
CREATE FUNCTION "requisition_audit_events_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    -- Default error code on purpose: client libraries (Prisma) report it with this message intact,
    -- whereas integrity-class codes get rewritten into generic "foreign key" errors.
    RAISE EXCEPTION 'requisition_audit_events is append-only: % is not allowed', TG_OP;
END;
$$;

CREATE TRIGGER "requisition_audit_events_no_update_delete"
    BEFORE UPDATE OR DELETE ON "requisition_audit_events"
    FOR EACH ROW EXECUTE FUNCTION "requisition_audit_events_immutable"();

-- Same lock-down as the other tables (see 20261202000001 / 20261202000004).
ALTER TABLE "requisition_audit_events" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "requisition_audit_events" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "requisition_audit_events" FROM authenticated;
  END IF;
END
$$;
