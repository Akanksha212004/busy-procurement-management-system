-- Lock the Module 2 tables away from Supabase's auto-generated Data API (PostgREST).
-- Same rationale as 20261202000001_enable_rls_users: RLS on with NO policies denies the
-- `anon` and `authenticated` roles every row; this API connects as the table owner, which
-- bypasses RLS. Prisma does not track RLS, so this causes no schema drift.
ALTER TABLE "requisitions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "requisition_line_items" ENABLE ROW LEVEL SECURITY;

-- Defence in depth: also drop the table privileges. Guarded so the migration still applies
-- on plain PostgreSQL, where these roles do not exist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "requisitions", "requisition_line_items" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "requisitions", "requisition_line_items" FROM authenticated;
  END IF;
END
$$;
