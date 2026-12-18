/**
 * Modul Laporan Stok & Mutasi Barang (O(N+M) & Anti CSV Formula Injection)
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const LaporanModule = {
  activeReportType: "stok",
  startDate: "",
  endDate: "",

  init() {
    const todayStr = UI.getLocalDateISO();
    const todayDate = new Date();
    todayDate.setDate(todayDate.getDate() - 30);
    const thirtyDaysAgoStr = UI.getLocalDateISO(todayDate);

    const startInput = document.getElementById("laporan-filter-start");
    const endInput = document.getElementById("laporan-filter-end");

    if (startInput) {
      startInput.value = thirtyDaysAgoStr;
      this.startDate = startInput.value;
      startInput.addEventListener("change", e => {
        this.startDate = e.target.value;
        this.render();
      });
    }
    if (endInput) {
      endInput.value = todayStr;
      this.endDate = endInput.value;
      endInput.addEventListener("change", e => {
        this.endDate = e.target.value;
        this.render();
      });
    }
  },

  switchReportType(type) {
    this.activeReportType = type;
    document.getElementById("btn-rep-stok").className = `btn ${type === "stok" ? "btn-primary" : "btn-outline-primary"}`;
    document.getElementById("btn-rep-mutasi").className = `btn ${type === "mutasi" ? "btn-primary" : "btn-outline-primary"}`;

    const dateFilterWrapper = document.getElementById("laporan-date-filter-group");
    if (dateFilterWrapper) {
      dateFilterWrapper.style.display = type === "mutasi" ? "flex" : "none";
    }
    this.render();
  },

  /**
   * Menghitung mutasi periode secara akurat dalam O(N + M):
   * - Menghitung net perubahan stok dalam periode [startDate, endDate]
   * - Menghitung net perubahan stok SETELAH endDate hingga saat ini agar Stok Akhir Periode akurat
   *   meski user memfilter periode lampau.
   */
  buildMutationRows(barangList, allMasuk, allKeluar, startDate, endDate, allOpname = [], allRetur = []) {
    const invItems = barangList.filter(b => b.is_active !== false && (!b.jenis || b.jenis === "INV"));
    const stats = new Map();

    const ensure = id => {
      const key = Number(id);
      if (!stats.has(key)) {
        stats.set(key, { masukPeriod: 0, keluarPeriod: 0, adjPeriod: 0, netAfterEnd: 0 });
      }
      return stats.get(key);
    };

    const inPeriod = tgl => (!startDate || tgl >= startDate) && (!endDate || tgl <= endDate);
    const isAfterEnd = tgl => Boolean(endDate && tgl > endDate);

    allMasuk.forEach(m => {
      if (!m.barang_id) return;
      const qty = Number(m.jumlah) || 0;
      const s = ensure(m.barang_id);
      if (inPeriod(m.tanggal)) s.masukPeriod += qty;
      if (isAfterEnd(m.tanggal)) s.netAfterEnd += qty;
    });

    allKeluar.forEach(k => {
      if (!k.barang_id) return;
      const qty = Number(k.jumlah) || 0;
      const s = ensure(k.barang_id);
      if (inPeriod(k.tanggal)) s.keluarPeriod += qty;
      if (isAfterEnd(k.tanggal)) s.netAfterEnd -= qty;
    });

    allRetur.forEach(r => {
      if (!r.barang_id) return;
      const qty = Number(r.jumlah) || 0;
      const delta = r.jenis_retur === "RETUR_MASUK" ? qty : -qty;
      const s = ensure(r.barang_id);
      if (inPeriod(r.tanggal)) s.adjPeriod += delta;
      if (isAfterEnd(r.tanggal)) s.netAfterEnd += delta;
    });

    allOpname.forEach(o => {
      if (!o.barang_id) return;
      const delta = Number(o.selisih) || 0;
      const s = ensure(o.barang_id);
      if (inPeriod(o.tanggal)) s.adjPeriod += delta;
      if (isAfterEnd(o.tanggal)) s.netAfterEnd += delta;
    });

    return invItems.map(b => {
      const s = stats.get(Number(b.id)) || { masukPeriod: 0, keluarPeriod: 0, adjPeriod: 0, netAfterEnd: 0 };
      const currentStock = Number(b.stok) || 0;
      const stokAkhirPeriode = currentStock - s.netAfterEnd;
      const stokAwalPeriode = stokAkhirPeriode - (s.masukPeriod - s.keluarPeriod + s.adjPeriod);
      return {
        ...b,
        stokAwal: stokAwalPeriode,
        masukQty: s.masukPeriod,
        keluarQty: s.keluarPeriod,
        adjQty: s.adjPeriod,
        stokAkhir: stokAkhirPeriode
      };
    });
  },

  buildStockCsv(barangList, currentDateLabel) {
    const invItems = barangList.filter(b => b.is_active !== false && (!b.jenis || b.jenis === "INV"));
    const lines = [
      "LAPORAN STOK BARANG & NILAI ASET",
      "PT. TEKNOLOGI HANDAL NUSANTARA",
      `Tanggal Cetak: ${currentDateLabel}`,
      "",
      "No,Kode Barang,Nama Barang,Kategori,Lokasi Rak,Stok,Satuan,Harga Satuan,Total Nilai,Status"
    ];

    invItems.forEach((b, idx) => {
      const hargaSatuan = Number(b.harga_jual) || 0;
      const stok = Number(b.stok) || 0;
      const total = stok * hargaSatuan;
      lines.push([
        UI.sanitizeCsvCell(idx + 1),
        UI.sanitizeCsvCell(b.kode),
        UI.sanitizeCsvCell(b.nama),
        UI.sanitizeCsvCell(b.kategori_nama),
        UI.sanitizeCsvCell(b.lokasi || "-"),
        UI.sanitizeCsvCell(stok),
        UI.sanitizeCsvCell(b.satuan),
        UI.sanitizeCsvCell(hargaSatuan),
        UI.sanitizeCsvCell(total),
        UI.sanitizeCsvCell(b.status)
      ].join(","));
    });

    return "\uFEFF" + lines.join("\n");
  },

  buildMutationCsv(rows, startDate, endDate) {
    const lines = [
      "LAPORAN MUTASI BARANG (MASUK & KELUAR)",
      "PT. TEKNOLOGI HANDAL NUSANTARA",
      `Periode: ${startDate} s/d ${endDate}`,
      "",
      "No,Kode Barang,Nama Barang,Kategori,Stok Awal,Barang Masuk,Barang Keluar,Penyesuaian/Retur,Stok Akhir,Satuan,Status"
    ];

    rows.forEach((r, idx) => {
      lines.push([
        UI.sanitizeCsvCell(idx + 1),
        UI.sanitizeCsvCell(r.kode),
        UI.sanitizeCsvCell(r.nama),
        UI.sanitizeCsvCell(r.kategori_nama),
        UI.sanitizeCsvCell(r.stokAwal),
        UI.sanitizeCsvCell(r.masukQty),
        UI.sanitizeCsvCell(r.keluarQty),
        UI.sanitizeCsvCell(r.adjQty),
        UI.sanitizeCsvCell(r.stokAkhir),
        UI.sanitizeCsvCell(r.satuan),
        UI.sanitizeCsvCell(r.status)
      ].join(","));
    });

    return "\uFEFF" + lines.join("\n");
  },

  render() {
    if (this.activeReportType === "stok") {
      this.renderLaporanStok();
    } else {
      this.renderLaporanMutasi();
    }
  },

  renderLaporanStok() {
    const items = db.getBarangWithDetails().filter(b => !b.jenis || b.jenis === "INV");
    const container = document.getElementById("laporan-table-container");
    const headerTitle = document.getElementById("laporan-header-title");
    const periodLabel = document.getElementById("laporan-period-label");

    if (headerTitle) headerTitle.innerText = "Laporan Posisi Stok Barang & Nilai Aset Fisik";
    if (periodLabel) periodLabel.innerText = `Data per tanggal: ${UI.formatTanggal(UI.getLocalDateISO(), true)}`;

    let totalNilaiAset = 0;
    let totalUnit = 0;

    let html = `
      <div class="table-responsive">
        <table class="data-table" id="laporan-print-table">
          <thead>
            <tr>
              <th style="width: 40px;" class="text-center">No</th>
              <th>Kode</th>
              <th>Nama Barang & Spesifikasi</th>
              <th>Kategori</th>
              <th>Lokasi Gudang</th>
              <th class="text-center">Stok</th>
              <th class="text-center">Satuan</th>
              <th class="text-right">Harga Satuan</th>
              <th class="text-right">Total Nilai Persediaan</th>
              <th class="text-center">Status</th>
            </tr>
          </thead>
          <tbody>
    `;

    items.forEach((b, idx) => {
      const hargaSatuan = Number(b.harga_jual) || 0;
      const stok = Number(b.stok) || 0;
      const subtotal = stok * hargaSatuan;
      totalNilaiAset += subtotal;
      totalUnit += stok;

      const hargaDisplay = hargaSatuan > 0
        ? UI.formatRupiah(hargaSatuan)
        : `<span class="text-muted" style="font-size: 11px;">Minta Penawaran</span>`;
      const subtotalDisplay = subtotal > 0
        ? UI.formatRupiah(subtotal)
        : `<span class="text-muted" style="font-size: 11px;">-</span>`;

      html += `
        <tr>
          <td class="text-center font-mono text-muted">${idx + 1}</td>
          <td><span class="badge-code font-mono">${UI.escapeHtml(b.kode)}</span></td>
          <td class="fw-semibold">
            <div>${UI.escapeHtml(b.nama)}</div>
            <small class="text-muted">${b.merek && b.merek !== "-" ? `Merek: ${UI.escapeHtml(b.merek)}` : ""}</small>
          </td>
          <td><span class="badge-category">${UI.escapeHtml(b.kategori_nama)}</span></td>
          <td>${UI.escapeHtml(b.lokasi || "Gudang Utama")}</td>
          <td class="text-center font-bold">${stok.toLocaleString("id-ID")}</td>
          <td class="text-center">${UI.escapeHtml(b.satuan)}</td>
          <td class="text-right font-mono">${hargaDisplay}</td>
          <td class="text-right font-mono font-bold text-primary">${subtotalDisplay}</td>
          <td class="text-center">${UI.getStatusBadge(b.status)}</td>
        </tr>
      `;
    });

    html += `
          </tbody>
          <tfoot>
            <tr class="table-footer-total">
              <td colspan="5" class="text-right font-bold">TOTAL KESELURUHAN:</td>
              <td class="text-center font-bold text-primary">${UI.formatAngka(totalUnit)}</td>
              <td>Unit/Pcs</td>
              <td></td>
              <td class="text-right font-bold text-success font-mono" style="font-size: 15px;">
                ${UI.formatRupiah(totalNilaiAset)}
              </td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;

    if (container) container.innerHTML = html;
  },

  renderLaporanMutasi() {
    const rows = this.buildMutationRows(
      db.getBarangWithDetails(),
      db.getAll("barang_masuk"),
      db.getAll("barang_keluar"),
      this.startDate,
      this.endDate,
      db.getAll("stok_opname"),
      db.getAll("retur_barang")
    );

    const container = document.getElementById("laporan-table-container");
    const headerTitle = document.getElementById("laporan-header-title");
    const periodLabel = document.getElementById("laporan-period-label");

    if (headerTitle) headerTitle.innerText = "Laporan Rekapitulasi Mutasi Barang (In / Out)";
    if (periodLabel) {
      periodLabel.innerText = `Periode: ${UI.formatTanggal(this.startDate)} s/d ${UI.formatTanggal(this.endDate)}`;
    }

    let html = `
      <div class="table-responsive">
        <table class="data-table" id="laporan-print-table">
          <thead>
            <tr>
              <th style="width: 40px;" class="text-center">No</th>
              <th>Kode</th>
              <th>Nama Barang</th>
              <th>Kategori</th>
              <th class="text-center">Stok Awal</th>
              <th class="text-center bg-blue-subtle">Masuk</th>
              <th class="text-center bg-red-subtle">Keluar</th>
              <th class="text-center">Opname/Retur</th>
              <th class="text-center">Stok Akhir</th>
              <th class="text-center">Satuan</th>
              <th class="text-center">Status</th>
            </tr>
          </thead>
          <tbody>
    `;

    rows.forEach((b, idx) => {
      const adjSign = b.adjQty > 0 ? `+${b.adjQty}` : `${b.adjQty}`;
      html += `
        <tr>
          <td class="text-center font-mono text-muted">${idx + 1}</td>
          <td><span class="badge-code">${UI.escapeHtml(b.kode)}</span></td>
          <td class="fw-semibold">${UI.escapeHtml(b.nama)}</td>
          <td><span class="badge-category">${UI.escapeHtml(b.kategori_nama)}</span></td>
          <td class="text-center font-mono">${b.stokAwal}</td>
          <td class="text-center font-bold text-success">+${b.masukQty}</td>
          <td class="text-center font-bold text-danger">-${b.keluarQty}</td>
          <td class="text-center font-mono">${adjSign}</td>
          <td class="text-center font-bold font-mono">${b.stokAkhir}</td>
          <td class="text-center">${UI.escapeHtml(b.satuan)}</td>
          <td class="text-center">${UI.getStatusBadge(b.status)}</td>
        </tr>
      `;
    });

    html += `</tbody></table></div>`;
    if (container) container.innerHTML = html;
  },

  exportCSV() {
    const isStok = this.activeReportType === "stok";
    const items = db.getBarangWithDetails();
    let csvContent = "";

    if (isStok) {
      csvContent = this.buildStockCsv(items, UI.formatTanggal(UI.getLocalDateISO()));
    } else {
      const rows = this.buildMutationRows(
        items,
        db.getAll("barang_masuk"),
        db.getAll("barang_keluar"),
        this.startDate,
        this.endDate,
        db.getAll("stok_opname"),
        db.getAll("retur_barang")
      );
      csvContent = this.buildMutationCsv(rows, this.startDate, this.endDate);
    }

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const filename = `Laporan_${isStok ? "Stok" : "Mutasi"}_THN_${UI.getLocalDateISO()}.csv`;

    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    UI.showToast("Export Berhasil", `Berkas ${filename} berhasil diunduh.`, "success");
  },

  printReport() {
    window.print();
  }
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = LaporanModule;
}
