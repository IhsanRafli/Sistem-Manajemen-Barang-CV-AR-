const test = require('node:test');
const assert = require('node:assert/strict');

// Inject UI global before requiring Dashboard & LaporanModule
global.UI = require('../js/ui');
const Dashboard = require('../js/dashboard');
const LaporanModule = require('../js/laporan');
const BarangKeluarModule = require('../js/barangKeluar');

test('LaporanModule.buildStockCsv uses harga_jual (not undefined), excludes NON/SVC, and sanitizes CSV cells', () => {
  const barangList = [
    { id: 1, kode: '1001', nama: '=EVIL()', kategori_nama: 'PLC', lokasi: 'Rak A', stok: 3, satuan: 'PCS', harga_jual: 150000, jenis: 'INV', status: 'Menipis', is_active: true },
    { id: 2, kode: '1002', nama: 'Jasa Instalasi', kategori_nama: 'Jasa', lokasi: '-', stok: 0, satuan: 'LOT', harga_jual: 500000, jenis: 'SVC', status: 'Habis', is_active: true },
    { id: 3, kode: '1003', nama: 'Barang Nonaktif', kategori_nama: 'PLC', lokasi: 'Rak B', stok: 5, satuan: 'PCS', harga_jual: 10000, jenis: 'INV', status: 'Aman', is_active: false }
  ];

  const csv = LaporanModule.buildStockCsv(barangList, '10/12/2026');
  assert.ok(!csv.includes('undefined'), 'CSV must never contain undefined');
  assert.ok(csv.includes(`"'=EVIL()"`), 'Formula cell must be escaped with leading apostrophe');
  assert.ok(csv.includes('"150000","450000"'), 'Subtotal must equal stok * harga_jual');
  assert.ok(!csv.includes('Jasa Instalasi'), 'SVC item must be excluded from stock valuation');
  assert.ok(!csv.includes('Barang Nonaktif'), 'Inactive item must be excluded');
});

test('LaporanModule.buildMutationRows accurately reconstructs opening and closing period stock', () => {
  // Barang A: live stock hari ini = 15
  // Periode laporan: 2026-11-01 s/d 2026-11-30
  // Transaksi dalam periode: +10 masuk (Nov 10), -3 keluar (Nov 15), +2 retur masuk (Nov 20), -1 opname selisih (Nov 25) -> net periode = +8
  // Transaksi setelah periode (Des 05): +5 masuk, -2 keluar -> netAfterEnd = +3
  // Maka Stok Akhir per Nov 30 = 15 - 3 = 12, dan Stok Awal per Nov 01 = 12 - 8 = 4.
  const barangList = [
    { id: 10, kode: 'A10', nama: 'Sensor A', kategori_nama: 'Sensor', stok: 15, satuan: 'PCS', jenis: 'INV', status: 'Aman', is_active: true }
  ];
  const masuk = [
    { barang_id: 10, tanggal: '2026-11-10', jumlah: 10 },
    { barang_id: 10, tanggal: '2026-12-05', jumlah: 5 }
  ];
  const keluar = [
    { barang_id: 10, tanggal: '2026-11-15', jumlah: 3 },
    { barang_id: 10, tanggal: '2026-12-05', jumlah: 2 }
  ];
  const retur = [
    { barang_id: 10, tanggal: '2026-11-20', jumlah: 2, jenis_retur: 'RETUR_MASUK' }
  ];
  const opname = [
    { barang_id: 10, tanggal: '2026-11-25', selisih: -1 }
  ];

  const rows = LaporanModule.buildMutationRows(
    barangList, masuk, keluar, '2026-11-01', '2026-11-30', opname, retur
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].stokAwal, 4);
  assert.equal(rows[0].masukQty, 10);
  assert.equal(rows[0].keluarQty, 3);
  assert.equal(rows[0].adjQty, 1);
  assert.equal(rows[0].stokAkhir, 12);
});

test('Dashboard.computeMetrics & computeMonthlySeries filter active INV items and respect year boundaries', () => {
  const barangList = [
    { id: 1, stok: 0, stok_minimum: 0, jenis: 'INV', is_active: true },  // low (0 <= 0)
    { id: 2, stok: 10, stok_minimum: 5, jenis: 'INV', is_active: true }, // aman
    { id: 3, stok: 0, stok_minimum: 5, jenis: 'SVC', is_active: true },  // excluded (SVC)
    { id: 4, stok: 0, stok_minimum: 5, jenis: 'INV', is_active: false }  // excluded (inactive)
  ];
  const masukList = [
    { tanggal: '2026-12-02', jumlah: 8 },
    { tanggal: '2025-12-02', jumlah: 99 } // tahun lalu, tidak boleh masuk Des 2026
  ];
  const keluarList = [
    { tanggal: '2026-12-04', jumlah: 4 },
    { tanggal: '2026-11-15', jumlah: 6 },
    { tanggal: '2025-12-04', jumlah: 77 } // tahun lalu
  ];

  const refDate = new Date('2026-12-10T10:00:00+07:00');
  const metrics = Dashboard.computeMetrics(barangList, keluarList, refDate);
  assert.deepEqual(metrics, {
    totalJenis: 2,
    totalStok: 10,
    lowStockCount: 1,
    keluarBulanIni: 4
  });

  const series = Dashboard.computeMonthlySeries(masukList, keluarList, refDate);
  assert.deepEqual(series.months, ['Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']);
  assert.deepEqual(series.masukData, [0, 0, 0, 0, 0, 8]);
  assert.deepEqual(series.keluarData, [0, 0, 0, 0, 6, 4]);
});

test('BarangKeluarModule.filterBarangOptions searches code, name, brand, category, and barcode', () => {
  const barang = [
    { id: 1, kode: 'SEN-01', nama: 'Sensor Suhu', merek: 'Acme', kategori_nama: 'Sensor', barcode: '899001' },
    { id: 2, kode: 'KBL-02', nama_barang: 'Kabel Data', merek: 'Beta', kategori: 'Kabel', barcode: '899002' }
  ];

  assert.deepEqual(BarangKeluarModule.filterBarangOptions(barang, 'sen-01'), [barang[0]]);
  assert.deepEqual(BarangKeluarModule.filterBarangOptions(barang, 'KABEL DATA'), [barang[1]]);
  assert.deepEqual(BarangKeluarModule.filterBarangOptions(barang, 'beta'), [barang[1]]);
  assert.deepEqual(BarangKeluarModule.filterBarangOptions(barang, '899001'), [barang[0]]);
  assert.deepEqual(BarangKeluarModule.filterBarangOptions(barang, 'no match'), []);
  assert.deepEqual(BarangKeluarModule.filterBarangOptions(barang, ''), barang);
});
