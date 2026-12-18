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
