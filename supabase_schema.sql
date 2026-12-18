-- ============================================================================
-- SKEMA DATABASE LENGKAP SUPABASE
-- SISTEM MANAJEMEN STOK BARANG & PELACAKAN TUJUAN
-- PT. TEKNOLOGI HANDAL NUSANTARA
-- ============================================================================
-- Petunjuk Penggunaan:
-- Buka Dashboard Supabase -> Project Anda -> Menu "SQL Editor" -> Buat Query Baru
-- Tempel (Paste) seluruh isi skrip SQL ini lalu klik "Run".
-- ============================================================================

-- 1. HAPUS TABEL LAMA JIKA ADA (OPSIONAL / URUTAN RELASI)
-- DROP TABLE IF EXISTS log_aktivitas CASCADE;
-- DROP TABLE IF EXISTS barang_keluar CASCADE;
-- DROP TABLE IF EXISTS barang_masuk CASCADE;
-- DROP TABLE IF EXISTS barang CASCADE;
-- DROP TABLE IF EXISTS kategori CASCADE;
-- DROP TABLE IF EXISTS users CASCADE;

-- ============================================================================
-- 2. TABEL: kategori (Master Kategori Barang)
-- ============================================================================
CREATE TABLE IF NOT EXISTS kategori (
  id BIGINT PRIMARY KEY,
  nama_kategori VARCHAR(255) NOT NULL,
  nama VARCHAR(255),
  deskripsi TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index pencarian kategori
CREATE INDEX IF NOT EXISTS idx_kategori_nama ON kategori(nama_kategori);


-- ============================================================================
-- 3. TABEL: barang (Master Data Barang & Inventaris)
-- ============================================================================
CREATE TABLE IF NOT EXISTS barang (
  id BIGSERIAL PRIMARY KEY,
  kode VARCHAR(100) UNIQUE NOT NULL,
  nama_barang TEXT NOT NULL,
  nama TEXT, -- Alias kompatibilitas frontend
  kategori TEXT,
  kategori_id BIGINT REFERENCES kategori(id) ON DELETE SET NULL,
  kategori_nama TEXT,
  merek VARCHAR(255),
  satuan VARCHAR(50) DEFAULT 'PCS',
  satuan_2 VARCHAR(50),
  rasio_satuan_2 NUMERIC,
  stok_saat_ini NUMERIC NOT NULL DEFAULT 0,
  stok NUMERIC NOT NULL DEFAULT 0, -- Alias kompatibilitas frontend
  stok_minimum NUMERIC NOT NULL DEFAULT 5,
  status VARCHAR(50) DEFAULT 'Aman',
  lokasi TEXT DEFAULT 'Gudang Utama',
  deskripsi TEXT,
  barcode VARCHAR(100),
  jenis VARCHAR(50) DEFAULT 'INV',
  harga_jual NUMERIC DEFAULT 0,
  harga_beli NUMERIC DEFAULT 0,
  foto TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index untuk percepat filter & pencarian barang
CREATE INDEX IF NOT EXISTS idx_barang_kode ON barang(kode);
CREATE INDEX IF NOT EXISTS idx_barang_nama ON barang(nama_barang);
CREATE INDEX IF NOT EXISTS idx_barang_merek ON barang(merek);
CREATE INDEX IF NOT EXISTS idx_barang_kategori_id ON barang(kategori_id);


-- ============================================================================
-- 4. TABEL: barang_masuk (Transaksi Restok & Penerimaan Barang)
-- ============================================================================
CREATE TABLE IF NOT EXISTS barang_masuk (
  id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
  kode_barang VARCHAR(100),
  nama_barang TEXT,
  barang_id BIGINT REFERENCES barang(id) ON DELETE SET NULL,
  jumlah NUMERIC NOT NULL DEFAULT 1,
  no_po VARCHAR(100),
  no_dokumen VARCHAR(100), -- Alias no_po
  supplier VARCHAR(255) DEFAULT '-',
  keterangan TEXT DEFAULT '-',
  user_input VARCHAR(255) DEFAULT 'Admin',
  user_id BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_barang_masuk_tanggal ON barang_masuk(tanggal);
CREATE INDEX IF NOT EXISTS idx_barang_masuk_barang_id ON barang_masuk(barang_id);


-- ============================================================================
-- 5. TABEL: barang_keluar (Transaksi Pengeluaran Barang & Pelacakan Tujuan)
-- ============================================================================
CREATE TABLE IF NOT EXISTS barang_keluar (
  id BIGSERIAL PRIMARY KEY,
  tanggal DATE NOT NULL DEFAULT CURRENT_DATE,
  kode_barang VARCHAR(100),
  nama_barang TEXT,
  barang_id BIGINT REFERENCES barang(id) ON DELETE SET NULL,
  jumlah NUMERIC NOT NULL DEFAULT 1,
  tujuan VARCHAR(255) NOT NULL,
  alamat_tujuan TEXT DEFAULT '-',
  pic VARCHAR(255),
  penerima VARCHAR(255), -- Alias pic
  no_surat_jalan VARCHAR(100),
  keterangan TEXT DEFAULT '-',
  user_input VARCHAR(255) DEFAULT 'Admin',
  user_id BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_barang_keluar_tanggal ON barang_keluar(tanggal);
CREATE INDEX IF NOT EXISTS idx_barang_keluar_tujuan ON barang_keluar(tujuan);
CREATE INDEX IF NOT EXISTS idx_barang_keluar_barang_id ON barang_keluar(barang_id);


-- ============================================================================
-- 6. TABEL: users (Manajemen Pengguna & Role-Based Access Control)
-- ============================================================================
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username VARCHAR(100) UNIQUE NOT NULL,
  password TEXT NOT NULL,
  nama_lengkap VARCHAR(255) NOT NULL,
  nama VARCHAR(255), -- Alias kompatibilitas
  role VARCHAR(50) NOT NULL DEFAULT 'Staff Gudang'
    CHECK (role IN ('Admin', 'Administrator', 'Staff Gudang', 'Viewer')),
  email VARCHAR(255),
  jabatan VARCHAR(255),
  created_at TIMESTAMPTZ DEFAULT NOW()
);


-- ============================================================================
-- 7. TABEL: log_aktivitas (Audit Trail Aktivitas Sistem)
-- ============================================================================
CREATE TABLE IF NOT EXISTS log_aktivitas (
  id BIGSERIAL PRIMARY KEY,
  waktu TIMESTAMPTZ DEFAULT NOW(),
  username VARCHAR(100),
  user_id BIGINT,
  nama_user VARCHAR(255),
  aksi VARCHAR(100) NOT NULL,
  detail TEXT,
  rincian TEXT -- Alias detail
);

CREATE INDEX IF NOT EXISTS idx_log_waktu ON log_aktivitas(waktu DESC);


-- ============================================================================
-- 8. TRIGGER OTOMATIS: SINKRONISASI KOLOM & TIMESTAMP
-- ============================================================================
-- Trigger untuk menyinkronkan nama & stok pada tabel barang
CREATE OR REPLACE FUNCTION sync_barang_fields()
RETURNS TRIGGER AS $$
BEGIN
  -- Sinkronisasi nama
  IF NEW.nama_barang IS NOT NULL AND (NEW.nama IS NULL OR NEW.nama = '') THEN
    NEW.nama := NEW.nama_barang;
  ELSIF NEW.nama IS NOT NULL AND (NEW.nama_barang IS NULL OR NEW.nama_barang = '') THEN
    NEW.nama_barang := NEW.nama;
  END IF;

  -- Keep the legacy stock alias synchronized without overwriting the changed value.
  IF TG_OP = 'INSERT' THEN
    IF NEW.stok_saat_ini IS DISTINCT FROM 0 THEN
      NEW.stok := NEW.stok_saat_ini;
    ELSE
      NEW.stok_saat_ini := COALESCE(NEW.stok, 0);
    END IF;
  ELSIF NEW.stok_saat_ini IS DISTINCT FROM OLD.stok_saat_ini THEN
    NEW.stok := NEW.stok_saat_ini;
  ELSIF NEW.stok IS DISTINCT FROM OLD.stok THEN
    NEW.stok_saat_ini := NEW.stok;
  ELSE
    NEW.stok := NEW.stok_saat_ini;
  END IF;

  -- Otomatis hitung status stok
  IF NEW.stok <= 0 THEN
    NEW.status := 'Habis';
  ELSIF NEW.stok <= NEW.stok_minimum THEN
    NEW.status := 'Menipis';
  ELSE
    NEW.status := 'Aman';
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_barang_fields ON barang;
CREATE TRIGGER trg_sync_barang_fields
BEFORE INSERT OR UPDATE ON barang
FOR EACH ROW EXECUTE FUNCTION sync_barang_fields();

-- Sinkronisasi nama kategori
CREATE OR REPLACE FUNCTION sync_kategori_fields()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.nama_kategori IS NOT NULL AND (NEW.nama IS NULL OR NEW.nama = '') THEN
    NEW.nama := NEW.nama_kategori;
  ELSIF NEW.nama IS NOT NULL AND (NEW.nama_kategori IS NULL OR NEW.nama_kategori = '') THEN
    NEW.nama_kategori := NEW.nama;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_kategori_fields ON kategori;
CREATE TRIGGER trg_sync_kategori_fields
BEFORE INSERT OR UPDATE ON kategori
FOR EACH ROW EXECUTE FUNCTION sync_kategori_fields();

-- Sinkronisasi users nama
CREATE OR REPLACE FUNCTION sync_user_fields()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.nama_lengkap IS NOT NULL AND (NEW.nama IS NULL OR NEW.nama = '') THEN
    NEW.nama := NEW.nama_lengkap;
  ELSIF NEW.nama IS NOT NULL AND (NEW.nama_lengkap IS NULL OR NEW.nama_lengkap = '') THEN
    NEW.nama_lengkap := NEW.nama;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_user_fields ON users;
CREATE TRIGGER trg_sync_user_fields
BEFORE INSERT OR UPDATE ON users
FOR EACH ROW EXECUTE FUNCTION sync_user_fields();

-- A single database transaction records the movement and updates stock while
-- holding a row lock, preventing concurrent users from overselling inventory.
CREATE OR REPLACE FUNCTION record_stock_movement(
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
  p_user_id BIGINT,
  p_user_input TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_barang barang%ROWTYPE;
  v_movement JSONB;
  v_stock NUMERIC;
  v_new_stock NUMERIC;
  v_username TEXT;
  v_action TEXT;
  v_detail TEXT;
  v_activity JSONB;
BEGIN
  IF p_jumlah IS NULL OR p_jumlah <= 0 THEN
    RAISE EXCEPTION 'Jumlah transaksi harus lebih besar dari 0';
  END IF;

  SELECT * INTO v_barang FROM barang WHERE id = p_barang_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Barang tidak ditemukan';
  END IF;

  v_stock := COALESCE(v_barang.stok_saat_ini, v_barang.stok, 0);
  IF p_is_inbound THEN
    v_new_stock := v_stock + p_jumlah;
    INSERT INTO barang_masuk AS inserted_movement (
      tanggal, kode_barang, nama_barang, barang_id, jumlah, no_po,
      no_dokumen, supplier, keterangan, user_input, user_id
    ) VALUES (
      COALESCE(p_tanggal, CURRENT_DATE), v_barang.kode, v_barang.nama_barang,
      v_barang.id, p_jumlah, COALESCE(p_no_dokumen, '-'),
      COALESCE(p_no_dokumen, '-'), COALESCE(p_supplier, '-'),
      COALESCE(p_keterangan, '-'), COALESCE(p_user_input, 'Admin'), p_user_id
    ) RETURNING to_jsonb(inserted_movement) INTO v_movement;
    v_action := 'BARANG_MASUK';
    v_detail := format(
      'Tambah stok %s (+%s %s) dari %s. Total stok: %s',
      v_barang.nama_barang, p_jumlah, v_barang.satuan,
      COALESCE(p_supplier, '-'), v_new_stock
    );
  ELSE
    IF p_tujuan IS NULL OR BTRIM(p_tujuan) = '' THEN
      RAISE EXCEPTION 'Tujuan barang keluar wajib diisi';
    END IF;
    IF p_jumlah > v_stock THEN
      RAISE EXCEPTION 'Stok tidak mencukupi. Stok tersedia: %', v_stock;
    END IF;

    v_new_stock := v_stock - p_jumlah;
    INSERT INTO barang_keluar AS inserted_movement (
      tanggal, kode_barang, nama_barang, barang_id, jumlah, tujuan, alamat_tujuan, pic,
      penerima, no_surat_jalan, keterangan, user_input, user_id
    ) VALUES (
      COALESCE(p_tanggal, CURRENT_DATE), v_barang.kode, v_barang.nama_barang,
      v_barang.id, p_jumlah, p_tujuan, COALESCE(p_alamat_tujuan, '-'), COALESCE(p_pic, '-'),
      COALESCE(p_pic, '-'), p_no_surat_jalan, COALESCE(p_keterangan, '-'),
      COALESCE(p_user_input, 'Admin'), p_user_id
    ) RETURNING to_jsonb(inserted_movement) INTO v_movement;
    v_action := 'BARANG_KELUAR';
    v_detail := format(
      'Keluarkan %s (-%s %s) tujuan ke %s. Sisa stok: %s',
      v_barang.nama_barang, p_jumlah, v_barang.satuan, p_tujuan, v_new_stock
    );
  END IF;

  UPDATE barang
  SET stok_saat_ini = v_new_stock, stok = v_new_stock, updated_at = NOW()
  WHERE id = p_barang_id;

  SELECT username INTO v_username FROM users WHERE id = p_user_id;
  INSERT INTO log_aktivitas AS logged_activity (username, user_id, nama_user, aksi, detail, rincian)
  VALUES (
    COALESCE(v_username, 'system'), p_user_id, COALESCE(p_user_input, 'System'),
    v_action, v_detail, v_detail
  ) RETURNING to_jsonb(logged_activity) INTO v_activity;

  RETURN jsonb_build_object('record', v_movement, 'new_stock', v_new_stock, 'activity', v_activity);
END;
$$;

REVOKE ALL ON FUNCTION record_stock_movement(
  BOOLEAN, BIGINT, DATE, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION record_stock_movement(
  BOOLEAN, BIGINT, DATE, NUMERIC, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT
) TO anon, authenticated;

CREATE OR REPLACE FUNCTION sync_inventory_id_sequences()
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
    'barang', 'barang_masuk', 'barang_keluar', 'users', 'log_aktivitas'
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

REVOKE ALL ON FUNCTION sync_inventory_id_sequences() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sync_inventory_id_sequences() TO anon, authenticated;


-- ============================================================================
-- 9. ROW LEVEL SECURITY (RLS) POLICIES
-- Memberikan hak akses penuh (CRUD) untuk public/anon key aplikasi web
-- ============================================================================
ALTER TABLE kategori ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for kategori" ON kategori;
CREATE POLICY "Allow public CRUD for kategori" ON kategori FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE barang ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for barang" ON barang;
CREATE POLICY "Allow public CRUD for barang" ON barang FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE barang_masuk ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for barang_masuk" ON barang_masuk;
CREATE POLICY "Allow public CRUD for barang_masuk" ON barang_masuk FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE barang_keluar ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for barang_keluar" ON barang_keluar;
CREATE POLICY "Allow public CRUD for barang_keluar" ON barang_keluar FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for users" ON users;
CREATE POLICY "Allow public CRUD for users" ON users FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

ALTER TABLE log_aktivitas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public CRUD for log_aktivitas" ON log_aktivitas;
CREATE POLICY "Allow public CRUD for log_aktivitas" ON log_aktivitas FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);


-- ============================================================================
-- 10. AKTIFKAN SUPABASE REALTIME REPLICATION
-- Agar perubahan data otomatis tersinkron ke semua browser / device pengguna
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'barang', 'kategori', 'barang_masuk', 'barang_keluar', 'users', 'log_aktivitas'
  ] LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END;
$$;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  barang, kategori, barang_masuk, barang_keluar, users, log_aktivitas
TO anon, authenticated;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;


-- ============================================================================
-- 11. DATA SEED PENGGUNA DEFAULT (Langsung Siap Login)
-- ============================================================================
INSERT INTO users (username, password, nama_lengkap, nama, role, email, jabatan)
VALUES 
  ('admin', 'admin123', 'Administrator', 'Administrator', 'Admin', NULL, 'Administrator')
ON CONFLICT (username) DO NOTHING;

-- Catat log inisialisasi awal
INSERT INTO log_aktivitas (username, nama_user, aksi, detail, rincian)
VALUES ('system', 'System Supabase', 'INIT_DATABASE', 'Inisialisasi skema database Supabase berhasil dilakukan.', 'Inisialisasi skema database Supabase berhasil dilakukan.');
