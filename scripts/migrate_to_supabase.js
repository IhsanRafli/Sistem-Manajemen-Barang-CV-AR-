/**
 * ============================================================================
 * SCRIPT MIGRASI DATA AWAL KE SUPABASE
 * PT. TEKNOLOGI HANDAL NUSANTARA
 * ============================================================================
 * Mengunggah 453 Kategori & 1.291 Master Barang dari JSON ke Supabase Cloud
 * secara idempoten (upsert otomatis tanpa data duplikat).
 *
 * Cara Menjalankan:
 * 1. Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY (disarankan) di .env
 * 2. Jalankan: npm run migrate:supabase
 * ============================================================================
 */

const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const isConfiguredValue = value =>
  Boolean(value) && !value.includes('[TEMPEL_') && !value.includes('YOUR_');

if (!isConfiguredValue(supabaseUrl) || !isConfiguredValue(supabaseKey)) {
  console.error('\n❌ KREDENSIAL SUPABASE BELUM DIISI DI .env!');
  console.error('Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY (untuk migrasi dengan RLS ketat).');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false }
});

const BATCH_SIZE = 100;

async function upsertBatches(table, records, conflictColumn) {
  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const batch = records.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from(table)
      .upsert(batch, { onConflict: conflictColumn });
    if (error) {
      throw new Error(`Gagal mengunggah ${table}, baris ${i + 1}-${i + batch.length}: ${error.message}`);
    }
    process.stdout.write(`  ✓ ${table}: ${Math.min(i + batch.length, records.length)}/${records.length}\r`);
  }
  console.log();
}

async function hasHargaModalTable() {
  const { error } = await supabase.from('barang_harga_modal').select('barang_id', { head: true, count: 'exact' });
  return !error;
}

async function migrateKategori() {
  const filePath = path.join(__dirname, '..', 'data', 'imported_kategori.json');
  if (!fs.existsSync(filePath)) throw new Error(`Berkas tidak ditemukan: ${filePath}`);

  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  console.log(`\n📂 Membaca ${raw.length} data kategori dari ${path.basename(filePath)}...`);

  const payload = raw.map(k => ({
    id: k.id,
    nama_kategori: k.nama,
    nama: k.nama,
    deskripsi: k.deskripsi || `Kategori ${k.nama}`
  }));

  await upsertBatches('kategori', payload, 'id');
  return payload.length;
}

async function migrateBarang() {
  const filePath = path.join(__dirname, '..', 'data', 'imported_barang.json');
  if (!fs.existsSync(filePath)) throw new Error(`Berkas tidak ditemukan: ${filePath}`);

  const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  console.log(`\n📦 Membaca ${raw.length} data barang dari ${path.basename(filePath)}...`);

  const useModalTable = await hasHargaModalTable();

  const payload = raw.map(b => {
    const stok = Number(b.stok) || 0;
    const stokMin = Number(b.stok_minimum ?? 5);
    let status = 'Aman';
    if (stok <= 0) status = 'Habis';
    else if (stok <= stokMin) status = 'Menipis';

    const row = {
      kode: String(b.kode).trim(),
      nama_barang: b.nama,
      nama: b.nama,
      kategori: b.kategori_nama || null,
      kategori_id: b.kategori_id || null,
      kategori_nama: b.kategori_nama || null,
      merek: b.merek || null,
      satuan: b.satuan || 'PCS',
      satuan_2: b.satuan_2 || null,
      rasio_satuan_2: b.rasio_satuan_2 || null,
      stok_saat_ini: stok,
      stok: stok,
      stok_minimum: stokMin,
      status: status,
      lokasi: b.lokasi || 'Gudang Utama - Suku Cadang',
      deskripsi: b.deskripsi || null,
      barcode: b.barcode || null,
      jenis: b.jenis || 'INV',
      harga_jual: Number(b.harga_jual) || 0,
      foto: b.foto || '',
      is_active: b.is_active !== undefined ? b.is_active : true,
      updated_at: new Date().toISOString()
    };

    if (!useModalTable) {
      row.harga_beli = Number(b.harga_beli) || 0;
    }
    return row;
  });

  const codes = payload.map(item => item.kode);
  if (new Set(codes).size !== codes.length) throw new Error('Ditemukan kode barang duplikat di imported_barang.json.');
  await upsertBatches('barang', payload, 'kode');

  if (useModalTable) {
    const { data: barangRows, error: fetchErr } = await supabase.from('barang').select('id, kode');
    if (fetchErr) throw new Error(`Gagal membaca ID barang untuk harga modal: ${fetchErr.message}`);
    const idByKode = new Map(barangRows.map(r => [r.kode, r.id]));
    const modalPayload = raw
      .filter(b => idByKode.has(String(b.kode).trim()))
      .map(b => ({
        barang_id: idByKode.get(String(b.kode).trim()),
        harga_beli: Number(b.harga_beli) || 0,
        updated_at: new Date().toISOString()
      }));
    await upsertBatches('barang_harga_modal', modalPayload, 'barang_id');
  }

  return payload.length;
}

async function verifyAdmin() {
  const { data, error } = await supabase
    .from('users')
    .select('username, role')
    .eq('username', 'admin')
    .maybeSingle();
  if (error) throw new Error(`Gagal memeriksa akun Admin: ${error.message}`);
  if (!data || !['Admin', 'Administrator'].includes(data.role)) {
    throw new Error('Akun Admin belum tersedia. Jalankan skema/migrasi SQL & provisioning Auth terlebih dahulu.');
  }
  console.log('  ✓ Akun Admin tersedia.');
}

async function runMigration() {
  console.log('===============================================================');
  console.log(' MIGRASI DATA DATABASE INVENTARIS KE SUPABASE CLOUD            ');
  console.log(' PT. TEKNOLOGI HANDAL NUSANTARA                                ');
  console.log('===============================================================');

  const startTime = Date.now();

  try {
    const { error: testErr } = await supabase.from('kategori').select('id', { head: true });
    if (testErr) {
      console.error('\n❌ Gagal terhubung ke tabel Supabase:', testErr.message);
      console.error('Pastikan skema SQL sudah dijalankan & SUPABASE_SERVICE_ROLE_KEY terisi di .env.');
      process.exit(1);
    }

    const kategoriCount = await migrateKategori();
    const barangCount = await migrateBarang();

    const { error: seqErr } = await supabase.rpc('sync_inventory_id_sequences');
    if (seqErr) {
      console.warn('⚠️ Peringatan sync sequence:', seqErr.message);
    } else {
      console.log('  ✓ Sequence ID database disinkronkan.');
    }

    await verifyAdmin();

    const [barangCountResult, kategoriCountResult] = await Promise.all([
      supabase.from('barang').select('id', { count: 'exact', head: true }),
      supabase.from('kategori').select('id', { count: 'exact', head: true })
    ]);
    if (barangCountResult.error) throw new Error(`Gagal memverifikasi jumlah barang: ${barangCountResult.error.message}`);
    if (kategoriCountResult.error) throw new Error(`Gagal memverifikasi jumlah kategori: ${kategoriCountResult.error.message}`);
    if (barangCountResult.count < barangCount || kategoriCountResult.count < kategoriCount) {
      throw new Error('Jumlah baris di Supabase kurang dari jumlah data sumber setelah upsert.');
    }

    const { error: logError } = await supabase.from('log_aktivitas').insert([
      {
        username: 'system',
        nama_user: 'Migration Script',
        aksi: 'MIGRASI_SUPABASE',
        detail: `Migrasi otomatis ${barangCount} barang dan ${kategoriCount} kategori selesai.`,
        rincian: `Migrasi otomatis ${barangCount} barang dan ${kategoriCount} kategori selesai.`,
        waktu: new Date().toISOString()
      }
    ]);
    if (logError) throw new Error(`Gagal menyimpan log migrasi: ${logError.message}`);

    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log('\n===============================================================');
    console.log(`🎉 MIGRASI ${barangCount} barang & ${kategoriCount} kategori selesai dalam ${duration} detik!`);
    console.log('===============================================================\n');
  } catch (err) {
    console.error('\n❌ Terjadi kesalahan saat migrasi:', err.message);
    process.exit(1);
  }
}

runMigration();
