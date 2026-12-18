-- PATCH KHUSUS AUTENTIKASI
-- Jalankan file ini jika tabel users sudah ada dan kolom auth_user_id/is_active sudah tersedia.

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

  SELECT id INTO v_existing_id
  FROM public.users
  WHERE LOWER(BTRIM(COALESCE(email, ''))) = v_email
    AND auth_user_id IS NULL
  ORDER BY id
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    UPDATE public.users
    SET auth_user_id = NEW.id,
        is_active = TRUE,
        updated_at = NOW()
    WHERE id = v_existing_id;
    RETURN NEW;
  END IF;

  v_raw_username := LOWER(REGEXP_REPLACE(
    COALESCE(NULLIF(BTRIM(NEW.raw_user_meta_data->>'username'), ''), split_part(v_email, '@', 1)),
    '[^a-z0-9._-]',
    '',
    'g'
  ));
  IF v_raw_username = '' THEN
    v_raw_username := 'user';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.users
    WHERE LOWER(BTRIM(username)) = v_raw_username
  ) THEN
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
  WHERE LOWER(BTRIM(username)) = v_clean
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

-- Sinkronkan akun Auth lama yang profil public.users-nya belum terbentuk.
UPDATE public.users AS u
SET auth_user_id = au.id,
    is_active = TRUE,
    updated_at = NOW()
FROM auth.users AS au
WHERE u.auth_user_id IS NULL
  AND LOWER(BTRIM(COALESCE(u.email, ''))) = LOWER(BTRIM(COALESCE(au.email, '')));

DO $$
DECLARE
  au RECORD;
  base_username TEXT;
  final_username TEXT;
  display_name TEXT;
BEGIN
  FOR au IN
    SELECT *
    FROM auth.users
    WHERE id NOT IN (SELECT auth_user_id FROM public.users WHERE auth_user_id IS NOT NULL)
  LOOP
    base_username := LOWER(REGEXP_REPLACE(
      COALESCE(NULLIF(BTRIM(au.raw_user_meta_data->>'username'), ''), split_part(COALESCE(au.email, ''), '@', 1)),
      '[^a-z0-9._-]',
      '',
      'g'
    ));
    IF base_username = '' THEN
      base_username := 'user';
    END IF;

    final_username := base_username;
    IF EXISTS (
      SELECT 1 FROM public.users
      WHERE LOWER(BTRIM(username)) = LOWER(BTRIM(final_username))
    ) THEN
      final_username := LEFT(base_username, 80) || '_' || SUBSTR(REPLACE(au.id::TEXT, '-', ''), 1, 6);
    END IF;

    display_name := COALESCE(
      NULLIF(BTRIM(au.raw_user_meta_data->>'nama_lengkap'), ''),
      final_username
    );

    INSERT INTO public.users (
      auth_user_id, username, nama_lengkap, nama, role, email, jabatan, is_active
    ) VALUES (
      au.id,
      final_username,
      display_name,
      display_name,
      'Viewer',
      LOWER(BTRIM(COALESCE(au.email, ''))),
      NULLIF(BTRIM(au.raw_user_meta_data->>'jabatan'), ''),
      TRUE
    )
    ON CONFLICT (auth_user_id) DO NOTHING;
  END LOOP;
END;
$$;
