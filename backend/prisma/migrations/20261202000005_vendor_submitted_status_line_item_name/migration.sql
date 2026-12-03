-- Module 2 corrections:
--   1. requisitions.vendor_name
--   2. requisition_status: PENDING_APPROVAL -> SUBMITTED (assignment lifecycle terminology)
--   3. requisition_line_items.item_name (product / item name); description becomes optional detail
--
-- Written as an additive, data-preserving change on top of 20261202000003. Earlier migrations are
-- not edited, so databases that already applied them upgrade cleanly.

-- 1. Vendor. Existing rows get an empty string (same convention as department / description).
ALTER TABLE "requisitions" ADD COLUMN "vendor_name" VARCHAR(150) NOT NULL DEFAULT '';

-- 2. Status rename. RENAME VALUE keeps every existing row (they now read SUBMITTED) and the
--    requisitions_submitted_state_chk CHECK (which only compares against 'DRAFT') stays valid.
ALTER TYPE "requisition_status" RENAME VALUE 'PENDING_APPROVAL' TO 'SUBMITTED';

-- 3. Line item name. Backfill from the old description so existing lines keep a meaningful name.
ALTER TABLE "requisition_line_items" ADD COLUMN "item_name" VARCHAR(255);
UPDATE "requisition_line_items" SET "item_name" = "description";
ALTER TABLE "requisition_line_items" ALTER COLUMN "item_name" SET NOT NULL;

ALTER TABLE "requisition_line_items" ALTER COLUMN "description" SET DEFAULT '';

ALTER TABLE "requisition_line_items" DROP CONSTRAINT "requisition_line_items_description_not_blank_chk";
ALTER TABLE "requisition_line_items" ADD CONSTRAINT "requisition_line_items_item_name_not_blank_chk"
    CHECK (char_length(btrim("item_name")) >= 1);
