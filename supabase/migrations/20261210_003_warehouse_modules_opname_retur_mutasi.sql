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
