-- ============================================================================
-- MIGRASI 005: AKSES PENUH ADMIN/ADMINISTRATOR, ROLE LAIN BACA SAJA
-- ============================================================================

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_role_check;

ALTER TABLE public.users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('Admin', 'Administrator', 'Staff Gudang', 'Viewer'));

CREATE OR REPLACE FUNCTION public.is_app_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT LOWER(BTRIM(COALESCE(public.current_app_role(), ''))) IN ('admin', 'administrator');
$$;

CREATE OR REPLACE FUNCTION public.is_app_operator()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_app_admin();
$$;

REVOKE ALL ON FUNCTION public.is_app_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_app_operator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_app_admin(), public.is_app_operator() TO authenticated;
