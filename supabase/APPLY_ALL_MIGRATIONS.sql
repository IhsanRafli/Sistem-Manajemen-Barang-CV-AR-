-- GABUNGAN MIGRASI 001 s/d 004 - PT. TEKNOLOGI HANDAL NUSANTARA
-- Tempel dan jalankan di Supabase Dashboard -> SQL Editor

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


-- ============================================================================
-- MIGRASI 002: INTEGRITAS SKEMA, CHECK CONSTRAINTS, SEQUENCE, TRIGGER PROTEKSI, & INDEX
-- PT. TEKNOLOGI HANDAL NUSANTARA
-- ============================================================================

-- 1. Sequence otomatis untuk kategori.id (sebelumnya BIGINT tanpa default)
CREATE SEQUENCE IF NOT EXISTS public.kategori_id_seq OWNED BY public.kategori.id;
ALTER TABLE public.kategori ALTER COLUMN id SET DEFAULT nextval('public.kategori_id_seq');
SELECT setval('public.kategori_id_seq', GREATEST(COALESCE((SELECT MAX(id) FROM public.kategori), 0), 1), (SELECT COALESCE(MAX(id), 0) > 0 FROM public.kategori));

-- 2. CHECK Constraints untuk integritas stok, harga, dan jumlah mutasi
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_barang_stok_saat_ini_nonneg') THEN
    ALTER TABLE public.barang ADD CONSTRAINT chk_barang_stok_saat_ini_nonneg CHECK (stok_saat_ini >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_barang_stok_nonneg') THEN
    ALTER TABLE public.barang ADD CONSTRAINT chk_barang_stok_nonneg CHECK (stok >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_barang_stok_min_nonneg') THEN
    ALTER TABLE public.barang ADD CONSTRAINT chk_barang_stok_min_nonneg CHECK (stok_minimum >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_barang_harga_jual_nonneg') THEN
    ALTER TABLE public.barang ADD CONSTRAINT chk_barang_harga_jual_nonneg CHECK (harga_jual >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_barang_masuk_jumlah_pos') THEN
    ALTER TABLE public.barang_masuk ADD CONSTRAINT chk_barang_masuk_jumlah_pos CHECK (jumlah > 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_barang_keluar_jumlah_pos') THEN
    ALTER TABLE public.barang_keluar ADD CONSTRAINT chk_barang_keluar_jumlah_pos CHECK (jumlah > 0);
  END IF;
END;
$$;

-- 3. Unik barcode & nomor surat jalan (jika terisi)
CREATE UNIQUE INDEX IF NOT EXISTS uq_barang_barcode
  ON public.barang(barcode)
  WHERE barcode IS NOT NULL AND BTRIM(barcode) <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_barang_keluar_no_sj
  ON public.barang_keluar(no_surat_jalan)
  WHERE no_surat_jalan IS NOT NULL AND BTRIM(no_surat_jalan) <> '';

-- 4. Foreign Key yang hilang & lindungi histori transaksi dari hard delete barang
ALTER TABLE public.barang
  ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.kategori
  ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE public.barang_masuk
  DROP CONSTRAINT IF EXISTS barang_masuk_barang_id_fkey,
  ADD CONSTRAINT barang_masuk_barang_id_fkey
    FOREIGN KEY (barang_id) REFERENCES public.barang(id) ON DELETE RESTRICT;

ALTER TABLE public.barang_keluar
  DROP CONSTRAINT IF EXISTS barang_keluar_barang_id_fkey,
  ADD CONSTRAINT barang_keluar_barang_id_fkey
    FOREIGN KEY (barang_id) REFERENCES public.barang(id) ON DELETE RESTRICT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'barang_masuk_user_id_fkey') THEN
    ALTER TABLE public.barang_masuk
      ADD CONSTRAINT barang_masuk_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'barang_keluar_user_id_fkey') THEN
    ALTER TABLE public.barang_keluar
      ADD CONSTRAINT barang_keluar_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'log_aktivitas_user_id_fkey') THEN
    ALTER TABLE public.log_aktivitas
      ADD CONSTRAINT log_aktivitas_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
  END IF;
END;
$$;

-- 5. Kolom audit terstruktur pada log_aktivitas
ALTER TABLE public.log_aktivitas
  ADD COLUMN IF NOT EXISTS table_name TEXT,
  ADD COLUMN IF NOT EXISTS record_id BIGINT,
  ADD COLUMN IF NOT EXISTS old_data JSONB,
  ADD COLUMN IF NOT EXISTS new_data JSONB;

-- 6. Hardening Trigger search_path & Blokir manipulasi stok langsung di luar RPC
CREATE OR REPLACE FUNCTION public.sync_barang_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.nama_barang IS NOT NULL AND (NEW.nama IS NULL OR NEW.nama = '') THEN
    NEW.nama := NEW.nama_barang;
  ELSIF NEW.nama IS NOT NULL AND (NEW.nama_barang IS NULL OR NEW.nama_barang = '') THEN
    NEW.nama_barang := NEW.nama;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.stok_saat_ini IS DISTINCT FROM 0 THEN
      NEW.stok := COALESCE(NEW.stok_saat_ini, 0);
    ELSE
      NEW.stok_saat_ini := COALESCE(NEW.stok, 0);
      NEW.stok := NEW.stok_saat_ini;
    END IF;
  ELSIF NEW.stok_saat_ini IS DISTINCT FROM OLD.stok_saat_ini THEN
    NEW.stok := COALESCE(NEW.stok_saat_ini, 0);
  ELSIF NEW.stok IS DISTINCT FROM OLD.stok THEN
    NEW.stok_saat_ini := COALESCE(NEW.stok, 0);
  ELSE
    NEW.stok := COALESCE(NEW.stok_saat_ini, 0);
  END IF;

  NEW.stok_saat_ini := COALESCE(NEW.stok_saat_ini, 0);
  NEW.stok := COALESCE(NEW.stok, 0);

  IF NEW.stok <= 0 THEN
    NEW.status := 'Habis';
  ELSIF NEW.stok <= COALESCE(NEW.stok_minimum, 5) THEN
    NEW.status := 'Menipis';
  ELSE
    NEW.status := 'Aman';
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_kategori_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.nama_kategori IS NOT NULL AND (NEW.nama IS NULL OR NEW.nama = '') THEN
    NEW.nama := NEW.nama_kategori;
  ELSIF NEW.nama IS NOT NULL AND (NEW.nama_kategori IS NULL OR NEW.nama_kategori = '') THEN
    NEW.nama_kategori := NEW.nama;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_user_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.nama_lengkap IS NOT NULL AND (NEW.nama IS NULL OR NEW.nama = '') THEN
    NEW.nama := NEW.nama_lengkap;
  ELSIF NEW.nama IS NOT NULL AND (NEW.nama_lengkap IS NULL OR NEW.nama_lengkap = '') THEN
    NEW.nama_lengkap := NEW.nama;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_barang_stock_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (NEW.stok_saat_ini IS DISTINCT FROM OLD.stok_saat_ini OR NEW.stok IS DISTINCT FROM OLD.stok) THEN
    IF current_setting('app.allow_stock_mutation', true) IS DISTINCT FROM 'true'
       AND current_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Perubahan stok langsung pada tabel barang ditolak. Gunakan modul Barang Masuk, Barang Keluar, Opname, atau Retur.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_barang_stock ON public.barang;
CREATE TRIGGER trg_protect_barang_stock
BEFORE UPDATE ON public.barang
FOR EACH ROW EXECUTE FUNCTION public.protect_barang_stock_columns();

-- 7. Perbarui sync_inventory_id_sequences agar mencakup kategori & gudang lanjutan
CREATE OR REPLACE FUNCTION public.sync_inventory_id_sequences()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  table_name TEXT;
  sequence_name TEXT;
  max_id BIGINT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'kategori', 'barang', 'barang_masuk', 'barang_keluar', 'users', 'log_aktivitas'
  ] LOOP
    sequence_name := pg_get_serial_sequence(format('public.%I', table_name), 'id');
    IF sequence_name IS NOT NULL THEN
      EXECUTE format('SELECT COALESCE(MAX(id), 0) FROM public.%I', table_name) INTO max_id;
      IF max_id = 0 THEN
        PERFORM setval(sequence_name, 1, FALSE);
      ELSE
        PERFORM setval(sequence_name, max_id, TRUE);
      END IF;
    END IF;
  END LOOP;
END;
$$;

-- 8. Generator Nomor Dokumen Sekuensial Anti-Duplikat
CREATE SEQUENCE IF NOT EXISTS public.doc_surat_jalan_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.doc_po_masuk_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.doc_retur_seq START 1;

CREATE OR REPLACE FUNCTION public.generate_document_number(p_type TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW() AT TIME ZONE 'Asia/Jakarta';
  v_seq BIGINT;
BEGIN
  IF p_type = 'SJ' THEN
    v_seq := nextval('public.doc_surat_jalan_seq');
    RETURN format('SJ-OUT/%s/%s', to_char(v_now, 'YYYY/MM'), lpad(v_seq::TEXT, 4, '0'));
  ELSIF p_type = 'PO' THEN
    v_seq := nextval('public.doc_po_masuk_seq');
    RETURN format('PO/THN/%s/%s', to_char(v_now, 'YYYY/MM'), lpad(v_seq::TEXT, 4, '0'));
  ELSIF p_type = 'RET' THEN
    v_seq := nextval('public.doc_retur_seq');
    RETURN format('RET/%s/%s', to_char(v_now, 'YYYY/MM'), lpad(v_seq::TEXT, 4, '0'));
  ELSE
    RAISE EXCEPTION 'Tipe dokumen tidak dikenal: %', p_type;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_document_number(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_document_number(TEXT) TO authenticated;

-- 9. Index Tambahan untuk Performa Query & Filter
CREATE INDEX IF NOT EXISTS idx_barang_jenis_active ON public.barang(jenis, is_active);
CREATE INDEX IF NOT EXISTS idx_barang_status ON public.barang(status);
CREATE INDEX IF NOT EXISTS idx_barang_barcode ON public.barang(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_barang_masuk_user_id ON public.barang_masuk(user_id);
CREATE INDEX IF NOT EXISTS idx_barang_keluar_user_id ON public.barang_keluar(user_id);
CREATE INDEX IF NOT EXISTS idx_barang_keluar_no_sj ON public.barang_keluar(no_surat_jalan);
CREATE INDEX IF NOT EXISTS idx_log_aksi ON public.log_aktivitas(aksi);
CREATE INDEX IF NOT EXISTS idx_log_user_id ON public.log_aktivitas(user_id);


-- ============================================================================
-- MIGRASI 003: MODUL GUDANG LANJUTAN (SURAT JALAN MULTI-ITEM, OPNAME, RETUR, MUTASI LOKASI)
-- PT. TEKNOLOGI HANDAL NUSANTARA
-- ============================================================================

-- 1. Header Surat Jalan Multi-Item
CREATE TABLE IF NOT EXISTS public.surat_jalan (
  id BIGSERIAL PRIMARY KEY,
  no_surat_jalan VARCHAR(100) UNIQUE NOT NULL,
  tanggal DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
  tujuan VARCHAR(255) NOT NULL,
  alamat_tujuan TEXT DEFAULT '-',
  penerima VARCHAR(255) NOT NULL,
  keterangan TEXT DEFAULT '-',
  user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  user_input VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.barang_keluar
  ADD COLUMN IF NOT EXISTS surat_jalan_id BIGINT REFERENCES public.surat_jalan(id) ON DELETE SET NULL;

-- Hapus unique index lama per baris barang_keluar karena multi-item berbagi 1 no_surat_jalan
DROP INDEX IF EXISTS public.uq_barang_keluar_no_sj;
CREATE INDEX IF NOT EXISTS idx_barang_keluar_sj_id ON public.barang_keluar(surat_jalan_id);

-- 2. Tabel Stok Opname (Penyesuaian Fisik vs Sistem)
CREATE TABLE IF NOT EXISTS public.stok_opname (
  id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
  barang_id BIGINT NOT NULL REFERENCES public.barang(id) ON DELETE RESTRICT,
  kode_barang VARCHAR(100) NOT NULL,
  nama_barang TEXT NOT NULL,
  stok_sistem NUMERIC NOT NULL,
  stok_fisik NUMERIC NOT NULL CHECK (stok_fisik >= 0),
  selisih NUMERIC NOT NULL,
  catatan TEXT DEFAULT '-',
  user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  user_input VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stok_opname_barang ON public.stok_opname(barang_id);
CREATE INDEX IF NOT EXISTS idx_stok_opname_tanggal ON public.stok_opname(tanggal DESC);

-- 3. Tabel Retur Barang (Masuk dari Tujuan / Keluar ke Supplier)
CREATE TABLE IF NOT EXISTS public.retur_barang (
  id BIGSERIAL PRIMARY KEY,
  no_retur VARCHAR(100) UNIQUE NOT NULL,
  jenis_retur VARCHAR(30) NOT NULL CHECK (jenis_retur IN ('RETUR_MASUK', 'RETUR_KELUAR')),
  tanggal DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
  barang_id BIGINT NOT NULL REFERENCES public.barang(id) ON DELETE RESTRICT,
  kode_barang VARCHAR(100) NOT NULL,
  nama_barang TEXT NOT NULL,
  jumlah NUMERIC NOT NULL CHECK (jumlah > 0),
  no_referensi VARCHAR(100) DEFAULT '-',
  pihak_terkait VARCHAR(255) NOT NULL,
  alasan TEXT DEFAULT '-',
  user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  user_input VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_retur_barang_id ON public.retur_barang(barang_id);
CREATE INDEX IF NOT EXISTS idx_retur_tanggal ON public.retur_barang(tanggal DESC);

-- 4. Tabel Mutasi Antar Lokasi / Rak
CREATE TABLE IF NOT EXISTS public.mutasi_lokasi (
  id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Jakarta')::DATE),
  barang_id BIGINT NOT NULL REFERENCES public.barang(id) ON DELETE RESTRICT,
  kode_barang VARCHAR(100) NOT NULL,
  nama_barang TEXT NOT NULL,
  lokasi_asal TEXT NOT NULL,
  lokasi_tujuan TEXT NOT NULL,
  catatan TEXT DEFAULT '-',
  user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
  user_input VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mutasi_lokasi_barang ON public.mutasi_lokasi(barang_id);

-- 5. RLS & Hak Akses Tabel Baru
GRANT SELECT ON public.surat_jalan, public.stok_opname, public.retur_barang, public.mutasi_lokasi TO authenticated;

ALTER TABLE public.surat_jalan ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "surat_jalan_select_authenticated" ON public.surat_jalan;
CREATE POLICY "surat_jalan_select_authenticated" ON public.surat_jalan
  FOR SELECT TO authenticated USING (public.current_app_role() IS NOT NULL);

ALTER TABLE public.stok_opname ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "stok_opname_select_authenticated" ON public.stok_opname;
CREATE POLICY "stok_opname_select_authenticated" ON public.stok_opname
  FOR SELECT TO authenticated USING (public.current_app_role() IS NOT NULL);

ALTER TABLE public.retur_barang ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "retur_barang_select_authenticated" ON public.retur_barang;
CREATE POLICY "retur_barang_select_authenticated" ON public.retur_barang
  FOR SELECT TO authenticated USING (public.current_app_role() IS NOT NULL);

ALTER TABLE public.mutasi_lokasi ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "mutasi_lokasi_select_authenticated" ON public.mutasi_lokasi;
CREATE POLICY "mutasi_lokasi_select_authenticated" ON public.mutasi_lokasi
  FOR SELECT TO authenticated USING (public.current_app_role() IS NOT NULL);

-- 6. RPC: Tambah Master Barang + Saldo Awal Tercatat di barang_masuk Secara Atomik
CREATE OR REPLACE FUNCTION public.create_barang_with_opening_stock(
  p_kode VARCHAR,
  p_nama TEXT,
  p_kategori_id BIGINT,
  p_merek VARCHAR,
  p_jenis VARCHAR,
  p_satuan VARCHAR,
  p_satuan_2 VARCHAR,
  p_rasio_satuan_2 NUMERIC,
  p_harga_jual NUMERIC,
  p_barcode VARCHAR,
  p_stok_awal NUMERIC,
  p_stok_minimum NUMERIC,
  p_lokasi TEXT,
  p_deskripsi TEXT,
  p_foto TEXT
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
  v_kat_nama TEXT;
  v_stok NUMERIC := COALESCE(p_stok_awal, 0);
  v_barang public.barang%ROWTYPE;
BEGIN
  v_caller_id := public.current_app_user_id();
  IF v_caller_id IS NULL OR NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin yang dapat menambah master barang';
  END IF;
  IF v_stok < 0 THEN
    RAISE EXCEPTION 'Stok awal tidak boleh negatif';
  END IF;

  SELECT username, nama_lengkap INTO v_caller_username, v_caller_name
  FROM public.users WHERE id = v_caller_id;

  SELECT COALESCE(nama_kategori, nama) INTO v_kat_nama
  FROM public.kategori WHERE id = p_kategori_id;

  INSERT INTO public.barang (
    kode, nama_barang, nama, kategori, kategori_id, kategori_nama,
    merek, jenis, satuan, satuan_2, rasio_satuan_2,
    stok_saat_ini, stok, stok_minimum, lokasi, deskripsi, barcode,
    harga_jual, foto, is_active, created_by, updated_by
  ) VALUES (
    BTRIM(p_kode), BTRIM(p_nama), BTRIM(p_nama), v_kat_nama, p_kategori_id, v_kat_nama,
    NULLIF(BTRIM(p_merek), ''), COALESCE(NULLIF(BTRIM(p_jenis), ''), 'INV'),
    UPPER(BTRIM(p_satuan)), NULLIF(UPPER(BTRIM(p_satuan_2)), ''), p_rasio_satuan_2,
    v_stok, v_stok, COALESCE(p_stok_minimum, 5), COALESCE(NULLIF(BTRIM(p_lokasi), ''), 'Gudang Utama - Suku Cadang'),
    p_deskripsi, NULLIF(BTRIM(p_barcode), ''), COALESCE(p_harga_jual, 0), COALESCE(p_foto, ''),
    TRUE, v_caller_id, v_caller_id
  )
  RETURNING * INTO v_barang;

  IF v_stok > 0 AND COALESCE(v_barang.jenis, 'INV') = 'INV' THEN
    INSERT INTO public.barang_masuk (
      tanggal, kode_barang, nama_barang, barang_id, jumlah, no_po, no_dokumen,
      supplier, keterangan, user_input, user_id
    ) VALUES (
      (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE, v_barang.kode, v_barang.nama_barang,
      v_barang.id, v_stok, 'SALDO-AWAL', 'SALDO-AWAL',
      'Saldo Awal Master', 'Stok awal saat pendaftaran master barang',
      v_caller_name, v_caller_id
    );
  END IF;

  INSERT INTO public.log_aktivitas (
    username, user_id, nama_user, aksi, detail, rincian, table_name, record_id, new_data
  ) VALUES (
    v_caller_username, v_caller_id, v_caller_name, 'TAMBAH_BARANG',
    format('Menambahkan master barang baru: %s - %s (Stok awal: %s %s)', v_barang.kode, v_barang.nama_barang, v_stok, v_barang.satuan),
    format('Menambahkan master barang baru: %s - %s (Stok awal: %s %s)', v_barang.kode, v_barang.nama_barang, v_stok, v_barang.satuan),
    'barang', v_barang.id, to_jsonb(v_barang)
  );

  RETURN to_jsonb(v_barang);
END;
$$;

-- 7. RPC: Pengeluaran Barang Multi-Item dalam 1 Surat Jalan Atomik
CREATE OR REPLACE FUNCTION public.record_multi_outbound(
  p_tanggal DATE,
  p_tujuan TEXT,
  p_alamat_tujuan TEXT,
  p_pic TEXT,
  p_keterangan TEXT,
  p_no_surat_jalan TEXT,
  p_items JSONB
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
  v_sj_no TEXT;
  v_sj public.surat_jalan%ROWTYPE;
  v_item JSONB;
  v_barang public.barang%ROWTYPE;
  v_qty NUMERIC;
  v_stock NUMERIC;
  v_new_stock NUMERIC;
  v_movements JSONB := '[]'::JSONB;
  v_movement JSONB;
  v_tanggal DATE := COALESCE(p_tanggal, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE);
BEGIN
  v_caller_id := public.current_app_user_id();
  IF v_caller_id IS NULL OR NOT public.is_app_operator() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin atau Administrator yang dapat memproses barang keluar';
  END IF;

  IF p_tujuan IS NULL OR BTRIM(p_tujuan) = '' THEN
    RAISE EXCEPTION 'Tujuan barang keluar wajib diisi';
  END IF;
  IF p_pic IS NULL OR BTRIM(p_pic) = '' THEN
    RAISE EXCEPTION 'Nama penerima / PIC wajib diisi';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Minimal harus ada 1 barang pada Surat Jalan';
  END IF;

  SELECT username, nama_lengkap INTO v_caller_username, v_caller_name
  FROM public.users WHERE id = v_caller_id;

  v_sj_no := COALESCE(NULLIF(BTRIM(p_no_surat_jalan), ''), public.generate_document_number('SJ'));

  INSERT INTO public.surat_jalan (
    no_surat_jalan, tanggal, tujuan, alamat_tujuan, penerima, keterangan, user_id, user_input
  ) VALUES (
    v_sj_no, v_tanggal, BTRIM(p_tujuan), COALESCE(NULLIF(BTRIM(p_alamat_tujuan), ''), '-'),
    BTRIM(p_pic), COALESCE(NULLIF(BTRIM(p_keterangan), ''), '-'), v_caller_id, v_caller_name
  ) RETURNING * INTO v_sj;

  PERFORM set_config('app.allow_stock_mutation', 'true', true);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := (v_item->>'jumlah')::NUMERIC;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Jumlah barang harus lebih besar dari 0';
    END IF;

    SELECT * INTO v_barang FROM public.barang WHERE id = (v_item->>'barang_id')::BIGINT FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Barang ID % tidak ditemukan', v_item->>'barang_id';
    END IF;
    IF COALESCE(v_barang.is_active, TRUE) = FALSE OR COALESCE(v_barang.jenis, 'INV') <> 'INV' THEN
      RAISE EXCEPTION 'Barang % tidak aktif atau bukan persediaan fisik (INV)', v_barang.nama_barang;
    END IF;

    v_stock := COALESCE(v_barang.stok_saat_ini, v_barang.stok, 0);
    IF v_qty > v_stock THEN
      RAISE EXCEPTION 'Stok % tidak mencukupi (tersedia: %, diminta: %)', v_barang.nama_barang, v_stock, v_qty;
    END IF;

    v_new_stock := v_stock - v_qty;

    INSERT INTO public.barang_keluar AS inserted_movement (
      tanggal, kode_barang, nama_barang, barang_id, jumlah, tujuan, alamat_tujuan,
      pic, penerima, no_surat_jalan, surat_jalan_id, keterangan, user_input, user_id
    ) VALUES (
      v_tanggal, v_barang.kode, v_barang.nama_barang, v_barang.id, v_qty,
      BTRIM(p_tujuan), COALESCE(NULLIF(BTRIM(p_alamat_tujuan), ''), '-'),
      BTRIM(p_pic), BTRIM(p_pic), v_sj_no, v_sj.id,
      COALESCE(NULLIF(BTRIM(p_keterangan), ''), '-'), v_caller_name, v_caller_id
    ) RETURNING to_jsonb(inserted_movement) INTO v_movement;

    UPDATE public.barang
    SET stok_saat_ini = v_new_stock, stok = v_new_stock, updated_at = NOW(), updated_by = v_caller_id
    WHERE id = v_barang.id;

    INSERT INTO public.log_aktivitas (
      username, user_id, nama_user, aksi, detail, rincian, table_name, record_id
    ) VALUES (
      v_caller_username, v_caller_id, v_caller_name, 'BARANG_KELUAR',
      format('Keluarkan %s (-%s %s) tujuan %s [%s]. Sisa stok: %s', v_barang.nama_barang, v_qty, v_barang.satuan, BTRIM(p_tujuan), v_sj_no, v_new_stock),
      format('Keluarkan %s (-%s %s) tujuan %s [%s]. Sisa stok: %s', v_barang.nama_barang, v_qty, v_barang.satuan, BTRIM(p_tujuan), v_sj_no, v_new_stock),
      'barang_keluar', (v_movement->>'id')::BIGINT
    );

    v_movements := v_movements || jsonb_build_array(jsonb_build_object('record', v_movement, 'new_stock', v_new_stock));
  END LOOP;

  RETURN jsonb_build_object('surat_jalan', to_jsonb(v_sj), 'items', v_movements);
END;
$$;

-- 8. RPC: Stok Opname Atomik
CREATE OR REPLACE FUNCTION public.record_stock_opname(
  p_barang_id BIGINT,
  p_stok_fisik NUMERIC,
  p_tanggal DATE DEFAULT NULL,
  p_catatan TEXT DEFAULT '-'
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
  v_stok_sistem NUMERIC;
  v_selisih NUMERIC;
  v_opname public.stok_opname%ROWTYPE;
  v_tanggal DATE := COALESCE(p_tanggal, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE);
BEGIN
  v_caller_id := public.current_app_user_id();
  IF v_caller_id IS NULL OR NOT public.is_app_operator() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin atau Administrator yang dapat melakukan stok opname';
  END IF;
  IF p_stok_fisik IS NULL OR p_stok_fisik < 0 THEN
    RAISE EXCEPTION 'Stok fisik hasil opname tidak boleh negatif';
  END IF;

  SELECT username, nama_lengkap INTO v_caller_username, v_caller_name
  FROM public.users WHERE id = v_caller_id;

  SELECT * INTO v_barang FROM public.barang WHERE id = p_barang_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barang tidak ditemukan';
  END IF;
  IF COALESCE(v_barang.jenis, 'INV') <> 'INV' THEN
    RAISE EXCEPTION 'Stok opname hanya berlaku untuk barang persediaan (INV)';
  END IF;

  v_stok_sistem := COALESCE(v_barang.stok_saat_ini, v_barang.stok, 0);
  v_selisih := p_stok_fisik - v_stok_sistem;

  PERFORM set_config('app.allow_stock_mutation', 'true', true);

  INSERT INTO public.stok_opname (
    tanggal, barang_id, kode_barang, nama_barang, stok_sistem, stok_fisik,
    selisih, catatan, user_id, user_input
  ) VALUES (
    v_tanggal, v_barang.id, v_barang.kode, v_barang.nama_barang, v_stok_sistem, p_stok_fisik,
    v_selisih, COALESCE(NULLIF(BTRIM(p_catatan), ''), '-'), v_caller_id, v_caller_name
  ) RETURNING * INTO v_opname;

  UPDATE public.barang
  SET stok_saat_ini = p_stok_fisik, stok = p_stok_fisik, updated_at = NOW(), updated_by = v_caller_id
  WHERE id = v_barang.id;

  INSERT INTO public.log_aktivitas (
    username, user_id, nama_user, aksi, detail, rincian, table_name, record_id
  ) VALUES (
    v_caller_username, v_caller_id, v_caller_name, 'STOK_OPNAME',
    format('Stok opname %s (%s): sistem=%s, fisik=%s, selisih=%s. Catatan: %s', v_barang.kode, v_barang.nama_barang, v_stok_sistem, p_stok_fisik, v_selisih, COALESCE(p_catatan, '-')),
    format('Stok opname %s (%s): sistem=%s, fisik=%s, selisih=%s. Catatan: %s', v_barang.kode, v_barang.nama_barang, v_stok_sistem, p_stok_fisik, v_selisih, COALESCE(p_catatan, '-')),
    'stok_opname', v_opname.id
  );

  RETURN jsonb_build_object('record', to_jsonb(v_opname), 'new_stock', p_stok_fisik);
END;
$$;

-- 9. RPC: Retur Barang Atomik
CREATE OR REPLACE FUNCTION public.record_stock_return(
  p_jenis_retur TEXT,
  p_barang_id BIGINT,
  p_jumlah NUMERIC,
  p_tanggal DATE DEFAULT NULL,
  p_no_referensi TEXT DEFAULT '-',
  p_pihak TEXT DEFAULT '-',
  p_alasan TEXT DEFAULT '-'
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
  v_stock NUMERIC;
  v_new_stock NUMERIC;
  v_no_retur TEXT;
  v_retur public.retur_barang%ROWTYPE;
  v_tanggal DATE := COALESCE(p_tanggal, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE);
BEGIN
  v_caller_id := public.current_app_user_id();
  IF v_caller_id IS NULL OR NOT public.is_app_operator() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin atau Administrator yang dapat mencatat retur';
  END IF;
  IF p_jenis_retur NOT IN ('RETUR_MASUK', 'RETUR_KELUAR') THEN
    RAISE EXCEPTION 'Jenis retur tidak valid';
  END IF;
  IF p_jumlah IS NULL OR p_jumlah <= 0 THEN
    RAISE EXCEPTION 'Jumlah retur harus lebih besar dari 0';
  END IF;
  IF p_pihak IS NULL OR BTRIM(p_pihak) = '' THEN
    RAISE EXCEPTION 'Pihak terkait (cabang/supplier) wajib diisi';
  END IF;

  SELECT username, nama_lengkap INTO v_caller_username, v_caller_name
  FROM public.users WHERE id = v_caller_id;

  SELECT * INTO v_barang FROM public.barang WHERE id = p_barang_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barang tidak ditemukan';
  END IF;
  IF COALESCE(v_barang.jenis, 'INV') <> 'INV' THEN
    RAISE EXCEPTION 'Retur stok hanya berlaku untuk barang persediaan (INV)';
  END IF;

  v_stock := COALESCE(v_barang.stok_saat_ini, v_barang.stok, 0);
  IF p_jenis_retur = 'RETUR_MASUK' THEN
    v_new_stock := v_stock + p_jumlah;
  ELSE
    IF p_jumlah > v_stock THEN
      RAISE EXCEPTION 'Stok tidak mencukupi untuk retur keluar ke supplier (tersedia: %)', v_stock;
    END IF;
    v_new_stock := v_stock - p_jumlah;
  END IF;

  v_no_retur := public.generate_document_number('RET');
  PERFORM set_config('app.allow_stock_mutation', 'true', true);

  INSERT INTO public.retur_barang (
    no_retur, jenis_retur, tanggal, barang_id, kode_barang, nama_barang,
    jumlah, no_referensi, pihak_terkait, alasan, user_id, user_input
  ) VALUES (
    v_no_retur, p_jenis_retur, v_tanggal, v_barang.id, v_barang.kode, v_barang.nama_barang,
    p_jumlah, COALESCE(NULLIF(BTRIM(p_no_referensi), ''), '-'), BTRIM(p_pihak),
    COALESCE(NULLIF(BTRIM(p_alasan), ''), '-'), v_caller_id, v_caller_name
  ) RETURNING * INTO v_retur;

  UPDATE public.barang
  SET stok_saat_ini = v_new_stock, stok = v_new_stock, updated_at = NOW(), updated_by = v_caller_id
  WHERE id = v_barang.id;

  INSERT INTO public.log_aktivitas (
    username, user_id, nama_user, aksi, detail, rincian, table_name, record_id
  ) VALUES (
    v_caller_username, v_caller_id, v_caller_name, p_jenis_retur,
    format('%s [%s] %s (%s %s) - %s. Stok baru: %s', p_jenis_retur, v_no_retur, v_barang.nama_barang, p_jumlah, v_barang.satuan, BTRIM(p_pihak), v_new_stock),
    format('%s [%s] %s (%s %s) - %s. Stok baru: %s', p_jenis_retur, v_no_retur, v_barang.nama_barang, p_jumlah, v_barang.satuan, BTRIM(p_pihak), v_new_stock),
    'retur_barang', v_retur.id
  );

  RETURN jsonb_build_object('record', to_jsonb(v_retur), 'new_stock', v_new_stock);
END;
$$;

-- 10. RPC: Mutasi Antar Lokasi / Rak
CREATE OR REPLACE FUNCTION public.record_location_transfer(
  p_barang_id BIGINT,
  p_lokasi_tujuan TEXT,
  p_tanggal DATE DEFAULT NULL,
  p_catatan TEXT DEFAULT '-'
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
  v_lokasi_asal TEXT;
  v_mutasi public.mutasi_lokasi%ROWTYPE;
  v_tanggal DATE := COALESCE(p_tanggal, (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE);
BEGIN
  v_caller_id := public.current_app_user_id();
  IF v_caller_id IS NULL OR NOT public.is_app_operator() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin atau Administrator yang dapat memindahkan lokasi barang';
  END IF;
  IF p_lokasi_tujuan IS NULL OR BTRIM(p_lokasi_tujuan) = '' THEN
    RAISE EXCEPTION 'Lokasi tujuan wajib diisi';
  END IF;

  SELECT username, nama_lengkap INTO v_caller_username, v_caller_name
  FROM public.users WHERE id = v_caller_id;

  SELECT * INTO v_barang FROM public.barang WHERE id = p_barang_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barang tidak ditemukan';
  END IF;

  v_lokasi_asal := COALESCE(NULLIF(BTRIM(v_barang.lokasi), ''), 'Gudang Utama');

  INSERT INTO public.mutasi_lokasi (
    tanggal, barang_id, kode_barang, nama_barang, lokasi_asal, lokasi_tujuan, catatan, user_id, user_input
  ) VALUES (
    v_tanggal, v_barang.id, v_barang.kode, v_barang.nama_barang,
    v_lokasi_asal, BTRIM(p_lokasi_tujuan), COALESCE(NULLIF(BTRIM(p_catatan), ''), '-'),
    v_caller_id, v_caller_name
  ) RETURNING * INTO v_mutasi;

  UPDATE public.barang
  SET lokasi = BTRIM(p_lokasi_tujuan), updated_at = NOW(), updated_by = v_caller_id
  WHERE id = v_barang.id;

  INSERT INTO public.log_aktivitas (
    username, user_id, nama_user, aksi, detail, rincian, table_name, record_id
  ) VALUES (
    v_caller_username, v_caller_id, v_caller_name, 'MUTASI_LOKASI',
    format('Pindah lokasi %s (%s): %s -> %s', v_barang.kode, v_barang.nama_barang, v_lokasi_asal, BTRIM(p_lokasi_tujuan)),
    format('Pindah lokasi %s (%s): %s -> %s', v_barang.kode, v_barang.nama_barang, v_lokasi_asal, BTRIM(p_lokasi_tujuan)),
    'mutasi_lokasi', v_mutasi.id
  );

  RETURN jsonb_build_object('record', to_jsonb(v_mutasi), 'lokasi', BTRIM(p_lokasi_tujuan));
END;
$$;

REVOKE ALL ON FUNCTION public.create_barang_with_opening_stock(VARCHAR, TEXT, BIGINT, VARCHAR, VARCHAR, VARCHAR, VARCHAR, NUMERIC, NUMERIC, VARCHAR, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_barang_with_opening_stock(VARCHAR, TEXT, BIGINT, VARCHAR, VARCHAR, VARCHAR, VARCHAR, NUMERIC, NUMERIC, VARCHAR, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.record_multi_outbound(DATE, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_multi_outbound(DATE, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.record_stock_opname(BIGINT, NUMERIC, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_opname(BIGINT, NUMERIC, DATE, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.record_stock_return(TEXT, BIGINT, NUMERIC, DATE, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_stock_return(TEXT, BIGINT, NUMERIC, DATE, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.record_location_transfer(BIGINT, TEXT, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_location_transfer(BIGINT, TEXT, DATE, TEXT) TO authenticated;

-- Tambahkan tabel baru ke Realtime publication (tanpa users & log_aktivitas)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['surat_jalan', 'stok_opname', 'retur_barang', 'mutasi_lokasi'] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END;
$$;


-- ============================================================================
-- MIGRASI 004: REGISTRASI PENGGUNA MANDIRI (SELF-SIGNUP) KE SUPABASE AUTH
-- PT. TEKNOLOGI HANDAL NUSANTARA
-- ============================================================================
-- Prinsip Keamanan (Least Privilege):
-- - Pendaftar mandiri SELALU mendapatkan role default 'Viewer' (hanya baca).
-- - Klien tidak bisa menentukan role dengan hak istimewa saat mendaftar.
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


