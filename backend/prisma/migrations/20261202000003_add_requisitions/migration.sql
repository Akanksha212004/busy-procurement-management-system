-- Module 2: requisitions and requisition line items.
--
-- The enum/table/index/foreign-key DDL mirrors what `prisma migrate dev` generates for
-- prisma/schema.prisma. The CHECK constraints at the bottom are hand-written because
-- Prisma's schema language cannot express them; Prisma ignores CHECK constraints when
-- diffing, so they do not cause drift. Existing tables are not touched.

-- CreateEnum
CREATE TYPE "requisition_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL');

-- CreateEnum
CREATE TYPE "requisition_priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateTable
CREATE TABLE "requisitions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "description" VARCHAR(2000) NOT NULL DEFAULT '',
    "department" VARCHAR(100) NOT NULL DEFAULT '',
    "priority" "requisition_priority" NOT NULL DEFAULT 'MEDIUM',
    "status" "requisition_status" NOT NULL DEFAULT 'DRAFT',
    "needed_by" DATE,
    "total_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "requester_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "requisitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requisition_line_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "requisition_id" UUID NOT NULL,
    "line_number" INTEGER NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" VARCHAR(20) NOT NULL DEFAULT 'each',
    "unit_price" DECIMAL(14,2) NOT NULL,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "requisition_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "requisitions_number_key" ON "requisitions"("number");

-- CreateIndex
CREATE INDEX "requisitions_requester_id_idx" ON "requisitions"("requester_id");

-- CreateIndex
CREATE INDEX "requisitions_status_idx" ON "requisitions"("status");

-- CreateIndex
CREATE INDEX "requisitions_archived_at_idx" ON "requisitions"("archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "requisition_line_items_requisition_id_line_number_key" ON "requisition_line_items"("requisition_id", "line_number");

-- AddForeignKey
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_requisition_id_fkey" FOREIGN KEY ("requisition_id") REFERENCES "requisitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written integrity rules (enforced by the database, not just the app).

ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_title_not_blank_chk"
    CHECK (char_length(btrim("title")) >= 3);

ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_total_amount_nonneg_chk"
    CHECK ("total_amount" >= 0);

-- Anything past DRAFT has been submitted: it has a submission time and a positive total.
ALTER TABLE "requisitions" ADD CONSTRAINT "requisitions_submitted_state_chk"
    CHECK (
        ("status" = 'DRAFT' AND "submitted_at" IS NULL)
        OR
        ("status" <> 'DRAFT' AND "submitted_at" IS NOT NULL AND "total_amount" > 0)
    );

ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_line_number_chk"
    CHECK ("line_number" >= 1);

ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_description_not_blank_chk"
    CHECK (char_length(btrim("description")) >= 1);

ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_quantity_positive_chk"
    CHECK ("quantity" > 0);

ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_unit_price_nonneg_chk"
    CHECK ("unit_price" >= 0);

-- The stored line total must equal quantity x unit price rounded to 2 decimals, so a bug in
-- (or a bypass of) the application can never persist an inconsistent amount.
ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_line_total_chk"
    CHECK ("line_total" = round("quantity" * "unit_price", 2));
