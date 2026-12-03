-- Module 1 initial migration: users table.
--
-- NOTE: the table/enum/index DDL mirrors what `prisma migrate dev` generates for
-- prisma/schema.prisma. The CHECK constraints at the bottom are hand-written
-- because Prisma's schema language cannot express them; Prisma ignores CHECK
-- constraints when diffing, so they will not cause drift.

-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('REQUESTER', 'APPROVER');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" VARCHAR(100) NOT NULL,
    "role" "user_role" NOT NULL DEFAULT 'REQUESTER',
    "approval_limit" DECIMAL(14,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- Hand-written integrity rules (enforced by the database, not just the app).

-- Emails are compared case-sensitively by the unique index, so force one canonical casing.
ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase_chk"
    CHECK ("email" = lower("email"));

ALTER TABLE "users" ADD CONSTRAINT "users_name_not_blank_chk"
    CHECK (char_length(btrim("name")) >= 2);

-- Every approver carries a limit (>= 0); requesters never do.
-- A NULL limit must never silently mean "unlimited".
ALTER TABLE "users" ADD CONSTRAINT "users_approval_limit_role_chk"
    CHECK (
        ("role" = 'APPROVER' AND "approval_limit" IS NOT NULL AND "approval_limit" >= 0)
        OR
        ("role" = 'REQUESTER' AND "approval_limit" IS NULL)
    );
