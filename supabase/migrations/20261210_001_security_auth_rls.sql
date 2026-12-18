-- ============================================================================
-- MIGRASI 001: KEAMANAN SUPABASE AUTH, PEMISAHAN HARGA MODAL, RLS KETAT, & STORAGE
-- PT. TEKNOLOGI HANDAL NUSANTARA
-- CATATAN: Review & jalankan di dev/staging terlebih dahulu sebelum production.
-- ============================================================================

-- 1. Integrasi tabel users dengan Supabase Auth (auth.users) & hapus password plaintext
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.users DROP COLUMN IF EXISTS password;

-- 2. Pisahkan kolom sensitif harga_beli ke tabel khusus Admin (barang_harga_modal)
CREATE TABLE IF NOT EXISTS public.barang_harga_modal (
  barang_id BIGINT PRIMARY KEY REFERENCES public.barang(id) ON DELETE CASCADE,
  harga_beli NUMERIC NOT NULL DEFAULT 0 CHECK (harga_beli >= 0),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'barang' AND column_name = 'harga_beli'
  ) THEN
    INSERT INTO public.barang_harga_modal (barang_id, harga_beli, updated_at)
    SELECT id, COALESCE(GREATEST(harga_beli, 0), 0), NOW()
    FROM public.barang
    ON CONFLICT (barang_id) DO UPDATE
      SET harga_beli = EXCLUDED.harga_beli,
          updated_at = NOW();

    ALTER TABLE public.barang DROP COLUMN harga_beli;
  END IF;
END;
$$;

-- 3. Fungsi Helper Identitas & Role Server-Side
CREATE OR REPLACE FUNCTION public.current_app_user_id()
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT id
  FROM public.users
  WHERE auth_user_id = auth.uid()
    AND is_active = TRUE
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role
  FROM public.users
  WHERE auth_user_id = auth.uid()
    AND is_active = TRUE
  LIMIT 1;
$$;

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

REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_app_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_app_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_app_operator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_app_user_id(), public.current_app_role(), public.is_app_admin(), public.is_app_operator() TO authenticated;

-- 4. Cabut seluruh akses anonim & perketat GRANT
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

GRANT SELECT ON public.kategori, public.barang, public.barang_masuk, public.barang_keluar, public.users, public.log_aktivitas TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.kategori TO authenticated;
GRANT INSERT, UPDATE ON public.barang, public.users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.barang_harga_modal TO authenticated;
GRANT INSERT ON public.log_aktivitas TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- 5. Kebijakan RLS Ketat (Berbasis auth.uid() & Role)
ALTER TABLE public.kategori ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for kategori" ON public.kategori;
DROP POLICY IF EXISTS "kategori_select_authenticated" ON public.kategori;
DROP POLICY IF EXISTS "kategori_write_admin" ON public.kategori;
CREATE POLICY "kategori_select_authenticated" ON public.kategori
  FOR SELECT TO authenticated
  USING (public.current_app_role() IS NOT NULL);
CREATE POLICY "kategori_write_admin" ON public.kategori
  FOR ALL TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

ALTER TABLE public.barang ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for barang" ON public.barang;
DROP POLICY IF EXISTS "barang_select_authenticated" ON public.barang;
DROP POLICY IF EXISTS "barang_insert_admin" ON public.barang;
DROP POLICY IF EXISTS "barang_update_admin" ON public.barang;
CREATE POLICY "barang_select_authenticated" ON public.barang
  FOR SELECT TO authenticated
  USING (public.current_app_role() IS NOT NULL);
CREATE POLICY "barang_insert_admin" ON public.barang
  FOR INSERT TO authenticated
  WITH CHECK (public.is_app_admin());
CREATE POLICY "barang_update_admin" ON public.barang
  FOR UPDATE TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

ALTER TABLE public.barang_harga_modal ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "barang_harga_modal_admin_only" ON public.barang_harga_modal;
CREATE POLICY "barang_harga_modal_admin_only" ON public.barang_harga_modal
  FOR ALL TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

ALTER TABLE public.barang_masuk ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for barang_masuk" ON public.barang_masuk;
DROP POLICY IF EXISTS "barang_masuk_select_authenticated" ON public.barang_masuk;
CREATE POLICY "barang_masuk_select_authenticated" ON public.barang_masuk
  FOR SELECT TO authenticated
  USING (public.current_app_role() IS NOT NULL);
-- INSERT/UPDATE/DELETE langsung ditolak; transaksi wajib melalui RPC record_stock_movement.

ALTER TABLE public.barang_keluar ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for barang_keluar" ON public.barang_keluar;
DROP POLICY IF EXISTS "barang_keluar_select_authenticated" ON public.barang_keluar;
CREATE POLICY "barang_keluar_select_authenticated" ON public.barang_keluar
  FOR SELECT TO authenticated
  USING (public.current_app_role() IS NOT NULL);
-- INSERT/UPDATE/DELETE langsung ditolak; transaksi wajib melalui RPC record_stock_movement.

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for users" ON public.users;
DROP POLICY IF EXISTS "users_select_self_or_admin" ON public.users;
DROP POLICY IF EXISTS "users_insert_admin" ON public.users;
DROP POLICY IF EXISTS "users_update_admin" ON public.users;
CREATE POLICY "users_select_self_or_admin" ON public.users
  FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR public.is_app_admin());
CREATE POLICY "users_insert_admin" ON public.users
  FOR INSERT TO authenticated
  WITH CHECK (public.is_app_admin());
CREATE POLICY "users_update_admin" ON public.users
  FOR UPDATE TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

ALTER TABLE public.log_aktivitas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for log_aktivitas" ON public.log_aktivitas;
DROP POLICY IF EXISTS "log_aktivitas_select_admin" ON public.log_aktivitas;
DROP POLICY IF EXISTS "log_aktivitas_insert_authenticated" ON public.log_aktivitas;
CREATE POLICY "log_aktivitas_select_admin" ON public.log_aktivitas
  FOR SELECT TO authenticated
  USING (public.is_app_admin());
CREATE POLICY "log_aktivitas_insert_authenticated" ON public.log_aktivitas
  FOR INSERT TO authenticated
  WITH CHECK (
    public.current_app_user_id() IS NOT NULL
    AND user_id = public.current_app_user_id()
  );
-- Tidak ada policy UPDATE/DELETE pada log_aktivitas (append-only).

-- 6. Hardening RPC record_stock_movement & sync_inventory_id_sequences
CREATE OR REPLACE FUNCTION public.record_stock_movement(
  p_is_inbound BOOLEAN,
  p_barang_id BIGINT,
  p_tanggal DATE,
  p_jumlah NUMERIC,
  p_tujuan TEXT,
  p_alamat_tujuan TEXT,
  p_pic TEXT,
  p_supplier TEXT,
  p_no_dokumen TEXT,
  p_keterangan TEXT,
  p_no_surat_jalan TEXT,
  p_user_id BIGINT DEFAULT NULL,
  p_user_input TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller_id BIGINT;
  v_caller_username TEXT;
  v_caller_name TEXT;
  v_barang public.barang%ROWTYPE;
  v_movement JSONB;
  v_stock NUMERIC;
  v_new_stock NUMERIC;
  v_action TEXT;
  v_detail TEXT;
  v_activity JSONB;
BEGIN
  v_caller_id := public.current_app_user_id();
  IF v_caller_id IS NULL OR NOT public.is_app_operator() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin atau Administrator terautentikasi yang dapat mencatat mutasi stok';
  END IF;

  SELECT username, nama_lengkap INTO v_caller_username, v_caller_name
  FROM public.users WHERE id = v_caller_id;

  IF p_jumlah IS NULL OR p_jumlah <= 0 THEN
    RAISE EXCEPTION 'Jumlah transaksi harus lebih besar dari 0';
  END IF;

  SELECT * INTO v_barang FROM public.barang WHERE id = p_barang_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barang tidak ditemukan';
  END IF;
  IF COALESCE(v_barang.is_active, TRUE) = FALSE THEN
    RAISE EXCEPTION 'Barang sudah dinonaktifkan dan tidak dapat ditransaksikan';
  END IF;
  IF COALESCE(v_barang.jenis, 'INV') <> 'INV' THEN
    RAISE EXCEPTION 'Hanya barang persediaan fisik (INV) yang dapat dicatat mutasi stoknya';
  END IF;

  v_stock := COALESCE(v_barang.stok_saat_ini, v_barang.stok, 0);
  PERFORM set_config('app.allow_stock_mutation', 'true', true);

  IF p_is_inbound THEN
    v_new_stock := v_stock + p_jumlah;
    INSERT INTO public.barang_masuk AS inserted_movement (
      tanggal, kode_barang, nama_barang, barang_id, jumlah, no_po,
      no_dokumen, supplier, keterangan, user_input, user_id
    ) VALUES (
      COALESCE(p_tanggal, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
      v_barang.kode, v_barang.nama_barang,
      v_barang.id, p_jumlah, COALESCE(NULLIF(BTRIM(p_no_dokumen), ''), '-'),
      COALESCE(NULLIF(BTRIM(p_no_dokumen), ''), '-'),
      COALESCE(NULLIF(BTRIM(p_supplier), ''), '-'),
      COALESCE(NULLIF(BTRIM(p_keterangan), ''), '-'),
      COALESCE(v_caller_name, 'Operator'), v_caller_id
    ) RETURNING to_jsonb(inserted_movement) INTO v_movement;

    v_action := 'BARANG_MASUK';
    v_detail := format(
      'Tambah stok %s (+%s %s) dari %s. Total stok: %s',
      v_barang.nama_barang, p_jumlah, v_barang.satuan,
      COALESCE(NULLIF(BTRIM(p_supplier), ''), '-'), v_new_stock
    );
  ELSE
    IF p_tujuan IS NULL OR BTRIM(p_tujuan) = '' THEN
      RAISE EXCEPTION 'Tujuan barang keluar wajib diisi';
    END IF;
    IF p_jumlah > v_stock THEN
      RAISE EXCEPTION 'Stok tidak mencukupi. Stok tersedia: %', v_stock;
    END IF;

    v_new_stock := v_stock - p_jumlah;
    INSERT INTO public.barang_keluar AS inserted_movement (
      tanggal, kode_barang, nama_barang, barang_id, jumlah, tujuan, alamat_tujuan, pic,
      penerima, no_surat_jalan, keterangan, user_input, user_id
    ) VALUES (
      COALESCE(p_tanggal, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
      v_barang.kode, v_barang.nama_barang,
      v_barang.id, p_jumlah, BTRIM(p_tujuan),
      COALESCE(NULLIF(BTRIM(p_alamat_tujuan), ''), '-'),
      COALESCE(NULLIF(BTRIM(p_pic), ''), '-'),
      COALESCE(NULLIF(BTRIM(p_pic), ''), '-'),
      p_no_surat_jalan,
      COALESCE(NULLIF(BTRIM(p_keterangan), ''), '-'),
      COALESCE(v_caller_name, 'Operator'), v_caller_id
    ) RETURNING to_jsonb(inserted_movement) INTO v_movement;

    v_action := 'BARANG_KELUAR';
    v_detail := format(
      'Keluarkan %s (-%s %s) tujuan ke %s. Sisa stok: %s',
      v_barang.nama_barang, p_jumlah, v_barang.satuan, BTRIM(p_tujuan), v_new_stock
    );
  END IF;

  UPDATE public.barang
  SET stok_saat_ini = v_new_stock, stok = v_new_stock, updated_at = NOW()
  WHERE id = p_barang_id;

  INSERT INTO public.log_aktivitas AS logged_activity (username, user_id, nama_user, aksi, detail, rincian)
  VALUES (
    COALESCE(v_caller_username, 'system'), v_caller_id, COALESCE(v_caller_name, 'Operator'),
    v_action, v_detail, v_detail
  ) RETURNING to_jsonb(logged_activity) INTO v_activity;

  RETURN jsonb_build_object('record', v_movement, 'new_stock', v_new_stock, 'activity', v_activity);
END;
$$;

REVOKE ALL ON FUNCTION public.record_stock_movement(
  BOOLEAN, BIGINT, DATE, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_movement(
  BOOLEAN, BIGINT, DATE, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT
) TO authenticated;

REVOKE ALL ON FUNCTION public.sync_inventory_id_sequences() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_inventory_id_sequences() TO service_role;

-- 7. Keluarkan users & log_aktivitas dari Supabase Realtime
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['users', 'log_aktivitas'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', tbl);
    END IF;
  END LOOP;
END;
$$;

-- 8. Storage Bucket untuk Foto Barang (Privat, maks 2 MB, hanya gambar)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'barang-images',
  'barang-images',
  FALSE,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "barang_images_select_authenticated" ON storage.objects;
DROP POLICY IF EXISTS "barang_images_write_admin" ON storage.objects;
DROP POLICY IF EXISTS "barang_images_update_admin" ON storage.objects;
DROP POLICY IF EXISTS "barang_images_delete_admin" ON storage.objects;

CREATE POLICY "barang_images_select_authenticated" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'barang-images' AND public.current_app_role() IS NOT NULL);

CREATE POLICY "barang_images_write_admin" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'barang-images' AND public.is_app_admin());

CREATE POLICY "barang_images_update_admin" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'barang-images' AND public.is_app_admin())
  WITH CHECK (bucket_id = 'barang-images' AND public.is_app_admin());

CREATE POLICY "barang_images_delete_admin" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'barang-images' AND public.is_app_admin());
