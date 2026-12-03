-- Lock the users table away from Supabase's auto-generated Data API (PostgREST).
--
-- Supabase grants the `anon` and `authenticated` roles access to new tables in
-- the `public` schema, and tables created by SQL migrations have row level
-- security OFF. With RLS off, anyone holding the project's (public) anon key
-- could read users.password_hash through https://<ref>.supabase.co/rest/v1/users.
--
-- Enabling RLS with NO policies denies those roles every row. This API is not
-- affected: it connects as the table owner (`postgres`), which bypasses RLS.
-- Prisma does not track RLS, so this does not cause schema drift.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;

-- Defence in depth: also drop the table privileges. Guarded so the migration
-- still applies on plain PostgreSQL, where these roles do not exist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "users" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "users" FROM authenticated;
  END IF;
END
$$;
