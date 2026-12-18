-- ============================================================================
-- MIGRASI 004: REGISTRASI PENGGUNA MANDIRI (SELF-SIGNUP) KE SUPABASE AUTH
-- PT. TEKNOLOGI HANDAL NUSANTARA
-- ============================================================================
-- Prinsip Keamanan (Least Privilege):
-- - Pendaftar mandiri SELALU mendapatkan role default 'Viewer' (hanya baca).
-- - Klien tidak bisa menentukan role Admin saat mendaftar.
-- - Jika Admin sudah mendaftarkan profil email di public.users sebelumnya
--   (dengan auth_user_id IS NULL), trigger menautkan akun ke profil tersebut.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email TEXT;
  v_raw_username TEXT;
  v_username TEXT;
  v_nama TEXT;
  v_jabatan TEXT;
  v_existing_id BIGINT;
BEGIN
  v_email := LOWER(BTRIM(COALESCE(NEW.email, '')));
  IF v_email = '' THEN
    RETURN NEW;
  END IF;

  -- Jika Admin sudah membuatkan profil dengan email yang sama, tautkan saja
  SELECT id INTO v_existing_id
  FROM public.users
  WHERE LOWER(BTRIM(COALESCE(email, ''))) = v_email
    AND auth_user_id IS NULL
  ORDER BY id
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.users
    SET auth_user_id = NEW.id,
        updated_at = NOW()
    WHERE id = v_existing_id;
    RETURN NEW;
  END IF;

  -- Jika belum ada profil, buat profil baru dengan role default 'Viewer'
  v_raw_username := LOWER(REGEXP_REPLACE(
    COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'username'), ''), split_part(v_email, '@', 1)),
    '[^a-z0-9._-]',
    '',
    'g'
  ));
  IF v_raw_username = '' THEN
    v_raw_username := 'user';
  END IF;

  IF EXISTS (SELECT 1 FROM public.users WHERE username = v_raw_username) THEN
    v_username := LEFT(v_raw_username, 80) || '_' || SUBSTR(REPLACE(NEW.id::TEXT, '-', ''), 1, 6);
  ELSE
    v_username := v_raw_username;
  END IF;

  v_nama := COALESCE(
    NULLIF(BTRIM(NEW.raw_user_meta_data->>'nama_lengkap'), ''),
    v_username
  );
  v_jabatan := NULLIF(BTRIM(NEW.raw_user_meta_data->>'jabatan'), '');

  INSERT INTO public.users (
    auth_user_id, username, nama_lengkap, nama, role, email, jabatan, is_active
  ) VALUES (
    NEW.id, v_username, v_nama, v_nama, 'Viewer', v_email, v_jabatan, TRUE
  )
  ON CONFLICT (auth_user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Helper aman agar pengguna bisa login memakai username atau email
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_identifier TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean TEXT := LOWER(BTRIM(COALESCE(p_identifier, '')));
  v_email TEXT;
BEGIN
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;
  IF POSITION('@' IN v_clean) > 0 THEN
    RETURN v_clean;
  END IF;

  SELECT LOWER(BTRIM(email)) INTO v_email
  FROM public.users
  WHERE LOWER(username) = v_clean
    AND is_active = TRUE
    AND auth_user_id IS NOT NULL
  LIMIT 1;

  RETURN NULLIF(v_email, '');
END;
$$;

CREATE OR REPLACE FUNCTION public.check_registration_availability(p_username TEXT, p_email TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_username TEXT := LOWER(BTRIM(COALESCE(p_username, '')));
  v_email TEXT := LOWER(BTRIM(COALESCE(p_email, '')));
  v_linkable_profile_id BIGINT;
  v_username_exists BOOLEAN;
  v_email_exists BOOLEAN;
BEGIN
  IF v_username = '' OR v_email = '' THEN
    RETURN JSONB_BUILD_OBJECT('username_available', false, 'email_available', false);
  END IF;

  SELECT id INTO v_linkable_profile_id
  FROM public.users
  WHERE LOWER(BTRIM(COALESCE(email, ''))) = v_email
    AND auth_user_id IS NULL
  ORDER BY id
  LIMIT 1;

  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE LOWER(BTRIM(username)) = v_username
      AND (v_linkable_profile_id IS NULL OR id <> v_linkable_profile_id)
  ) INTO v_username_exists;

  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE LOWER(BTRIM(COALESCE(email, ''))) = v_email
      AND auth_user_id IS NOT NULL
  ) INTO v_email_exists;

  RETURN JSONB_BUILD_OBJECT(
    'username_available', NOT v_username_exists,
    'email_available', NOT v_email_exists
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_login_email(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.check_registration_availability(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_registration_availability(TEXT, TEXT) TO anon, authenticated;

