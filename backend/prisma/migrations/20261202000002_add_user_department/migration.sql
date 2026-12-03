-- Adds users.department (the frontend's `User.department`).
-- NOT NULL with an empty-string default so existing rows and existing inserts stay valid.
-- (Same SQL `prisma migrate dev` generates for `department String @default("") @db.VarChar(100)`.)
-- RLS enabled by the previous migration applies to the new column automatically.
ALTER TABLE "users" ADD COLUMN "department" VARCHAR(100) NOT NULL DEFAULT '';
