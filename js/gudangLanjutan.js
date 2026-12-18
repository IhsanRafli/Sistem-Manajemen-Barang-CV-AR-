/**
 * Modul Operasional Gudang Lanjutan: Stok Opname, Retur Barang, & Mutasi Lokasi
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const GudangLanjutanModule = {
  isSubmittingOpname: false,
  isSubmittingRetur: false,
  isSubmittingMutasi: false,

  init() {
    const today = UI.getLocalDateISO();
    ["opname-form-tanggal", "retur-form-tanggal", "mutasi-form-tanggal"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = today;
    });

    const opnameSelect = document.getElementById("opname-form-barang");
    const opnameFisik = document.getElementById("opname-form-fisik");
    if (opnameSelect) opnameSelect.addEventListener("change", () => this.updateOpnamePreview());
    if (opnameFisik) opnameFisik.addEventListener("input", () => this.updateOpnamePreview());

    const mutasiSelect = document.getElementById("mutasi-form-barang");
    if (mutasiSelect) mutasiSelect.addEventListener("change", () => this.updateMutasiInfo());
  },

  render() {
    this.populateSelects();
    this.renderOpnameHistory();
    this.renderReturHistory();
    this.renderMutasiHistory();
  },

  populateSelects() {
    const invItems = db.getActiveBarang({ onlyInventory: true });
    const allActive = db.getActiveBarang();

    const opnameSel = document.getElementById("opname-form-barang");
    if (opnameSel) {
      const prev = opnameSel.value;
      opnameSel.innerHTML = `<option value="">-- Pilih Barang (${invItems.length}) --</option>` +
        invItems.map(b => `<option value="${Number(b.id)}">[${UI.escapeHtml(b.kode)}] ${UI.escapeHtml(b.nama)} (Sistem: ${Number(b.stok)} ${UI.escapeHtml(b.satuan)})</option>`).join("");
      if (prev) opnameSel.value = prev;
    }

    const returSel = document.getElementById("retur-form-barang");
    if (returSel) {
      const prev = returSel.value;
      returSel.innerHTML = `<option value="">-- Pilih Barang (${invItems.length}) --</option>` +
        invItems.map(b => `<option value="${Number(b.id)}">[${UI.escapeHtml(b.kode)}] ${UI.escapeHtml(b.nama)} (Stok: ${Number(b.stok)} ${UI.escapeHtml(b.satuan)})</option>`).join("");
      if (prev) returSel.value = prev;
    }

    const mutasiSel = document.getElementById("mutasi-form-barang");
    if (mutasiSel) {
      const prev = mutasiSel.value;
      mutasiSel.innerHTML = `<option value="">-- Pilih Barang (${allActive.length}) --</option>` +
        allActive.map(b => `<option value="${Number(b.id)}">[${UI.escapeHtml(b.kode)}] ${UI.escapeHtml(b.nama)} (${UI.escapeHtml(b.lokasi || "-")})</option>`).join("");
      if (prev) mutasiSel.value = prev;
    }
  },

  updateOpnamePreview() {
    const id = document.getElementById("opname-form-barang")?.value;
    const fisikRaw = document.getElementById("opname-form-fisik")?.value;
    const preview = document.getElementById("opname-preview-box");
    if (!preview) return;
    if (!id) {
      preview.style.display = "none";
      return;
    }

    const b = db.getById("barang", id);
    if (!b) return;
    const sistem = Number(b.stok) || 0;
    const fisik = fisikRaw === "" ? sistem : Number(fisikRaw);
    const selisih = fisik - sistem;
    const sign = selisih > 0 ? `+${selisih}` : `${selisih}`;

    preview.style.display = "block";
    preview.className = `alert-box ${selisih === 0 ? "alert-box-success" : "alert-info-box"}`;
    preview.innerHTML = `Stok Sistem: <strong>${sistem} ${UI.escapeHtml(b.satuan)}</strong> | Selisih Penyesuaian: <strong>${sign} ${UI.escapeHtml(b.satuan)}</strong>`;
  },

  updateMutasiInfo() {
    const id = document.getElementById("mutasi-form-barang")?.value;
    const asalEl = document.getElementById("mutasi-form-asal");
    if (!asalEl) return;
    const b = id ? db.getById("barang", id) : null;
    asalEl.value = b ? (b.lokasi || "Gudang Utama") : "";
  },

  async submitOpname(e) {
    e.preventDefault();
    if (this.isSubmittingOpname) return;

    const barang_id = document.getElementById("opname-form-barang").value;
    const tanggal = document.getElementById("opname-form-tanggal").value;
    const stokFisikRaw = document.getElementById("opname-form-fisik").value;
    const stok_fisik = Number(stokFisikRaw);
    const catatan = document.getElementById("opname-form-catatan").value.trim();

    if (!barang_id || stokFisikRaw === "" || !Number.isFinite(stok_fisik) || stok_fisik < 0) {
      UI.showToast("Peringatan", "Pilih barang dan masukkan stok fisik (>= 0) yang valid.", "warning");
      return;
    }

    const btn = document.querySelector("#form-stok-opname button[type='submit']");
    this.isSubmittingOpname = true;
    UI.setButtonLoading(btn, true, "Menyimpan...");
    try {
      await db.catatStokOpname({ barang_id, stok_fisik, tanggal, catatan });
      UI.showToast("Stok Opname Tercatat", "Penyesuaian stok opname berhasil disimpan.", "success");
      document.getElementById("form-stok-opname").reset();
      document.getElementById("opname-form-tanggal").value = UI.getLocalDateISO();
      this.updateOpnamePreview();
      this.render();
      if (typeof Dashboard !== "undefined") Dashboard.render();
    } catch (err) {
      UI.showToast("Gagal Opname", err.message, "danger");
    } finally {
      this.isSubmittingOpname = false;
      UI.setButtonLoading(btn, false);
    }
  },

  async submitRetur(e) {
    e.preventDefault();
    if (this.isSubmittingRetur) return;

    const jenis_retur = document.getElementById("retur-form-jenis").value;
    const barang_id = document.getElementById("retur-form-barang").value;
    const tanggal = document.getElementById("retur-form-tanggal").value;
    const jumlah = Number(document.getElementById("retur-form-jumlah").value);
    const pihak = document.getElementById("retur-form-pihak").value.trim();
    const no_referensi = document.getElementById("retur-form-ref").value.trim();
    const alasan = document.getElementById("retur-form-alasan").value.trim();

    if (!barang_id || !Number.isFinite(jumlah) || jumlah <= 0 || !pihak) {
      UI.showToast("Peringatan", "Barang, jumlah (> 0), dan pihak terkait wajib diisi.", "warning");
      return;
    }

    const btn = document.querySelector("#form-retur-barang button[type='submit']");
    this.isSubmittingRetur = true;
    UI.setButtonLoading(btn, true, "Menyimpan...");
    try {
      await db.catatReturBarang({ jenis_retur, barang_id, jumlah, tanggal, no_referensi, pihak, alasan });
      UI.showToast("Retur Tercatat", "Transaksi retur barang berhasil diproses.", "success");
      document.getElementById("form-retur-barang").reset();
      document.getElementById("retur-form-tanggal").value = UI.getLocalDateISO();
      this.render();
      if (typeof Dashboard !== "undefined") Dashboard.render();
    } catch (err) {
      UI.showToast("Gagal Retur", err.message, "danger");
    } finally {
      this.isSubmittingRetur = false;
      UI.setButtonLoading(btn, false);
    }
  },

  async submitMutasi(e) {
    e.preventDefault();
    if (this.isSubmittingMutasi) return;

    const barang_id = document.getElementById("mutasi-form-barang").value;
    const tanggal = document.getElementById("mutasi-form-tanggal").value;
    const lokasi_tujuan = document.getElementById("mutasi-form-tujuan").value.trim();
    const catatan = document.getElementById("mutasi-form-catatan").value.trim();

    if (!barang_id || !lokasi_tujuan) {
      UI.showToast("Peringatan", "Pilih barang dan isi lokasi rak tujuan!", "warning");
      return;
    }

    const btn = document.querySelector("#form-mutasi-lokasi button[type='submit']");
    this.isSubmittingMutasi = true;
    UI.setButtonLoading(btn, true, "Memindahkan...");
    try {
      await db.catatMutasiLokasi({ barang_id, lokasi_tujuan, tanggal, catatan });
      UI.showToast("Mutasi Lokasi Tersimpan", `Lokasi barang dipindahkan ke ${lokasi_tujuan}.`, "success");
      document.getElementById("form-mutasi-lokasi").reset();
      document.getElementById("mutasi-form-tanggal").value = UI.getLocalDateISO();
      this.render();
    } catch (err) {
      UI.showToast("Gagal Mutasi Lokasi", err.message, "danger");
    } finally {
      this.isSubmittingMutasi = false;
      UI.setButtonLoading(btn, false);
    }
  },

  renderOpnameHistory() {
    const tbody = document.getElementById("opname-table-body");
    if (!tbody) return;
    const rows = db.getAll("stok_opname");
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-muted">Belum ada catatan stok opname.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.slice(0, 50).map(r => {
      const sel = Number(r.selisih) || 0;
      const selClass = sel === 0 ? "text-success" : (sel > 0 ? "text-primary" : "text-danger");
      return `
        <tr>
          <td>${UI.formatTanggal(r.tanggal)}</td>
          <td><span class="badge-code">${UI.escapeHtml(r.kode_barang)}</span> ${UI.escapeHtml(r.nama_barang)}</td>
          <td class="text-center font-mono">${Number(r.stok_sistem)}</td>
          <td class="text-center font-mono font-bold">${Number(r.stok_fisik)}</td>
          <td class="text-center font-mono font-bold ${selClass}">${sel > 0 ? `+${sel}` : sel}</td>
          <td><small>${UI.escapeHtml(r.catatan || "-")} (${UI.escapeHtml(r.user_input || "-")})</small></td>
        </tr>
      `;
    }).join("");
  },

  renderReturHistory() {
    const tbody = document.getElementById("retur-table-body");
    if (!tbody) return;
    const rows = db.getAll("retur_barang");
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-center py-4 text-muted">Belum ada transaksi retur.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.slice(0, 50).map(r => `
      <tr>
        <td>${UI.formatTanggal(r.tanggal)}</td>
        <td><span class="badge-doc">${UI.escapeHtml(r.no_retur)}</span></td>
        <td><span class="badge ${r.jenis_retur === "RETUR_MASUK" ? "badge-success" : "badge-warning"}">${UI.escapeHtml(r.jenis_retur)}</span></td>
        <td><span class="badge-code">${UI.escapeHtml(r.kode_barang)}</span> ${UI.escapeHtml(r.nama_barang)}</td>
        <td class="font-bold">${Number(r.jumlah)}</td>
        <td>${UI.escapeHtml(r.pihak_terkait)} <small class="text-muted">(${UI.escapeHtml(r.alasan || "-")})</small></td>
      </tr>
    `).join("");
  },

  renderMutasiHistory() {
    const tbody = document.getElementById("mutasi-table-body");
    if (!tbody) return;
    const rows = db.getAll("mutasi_lokasi");
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4 text-muted">Belum ada mutasi antar lokasi/rak.</td></tr>`;
      return;
    }
    tbody.innerHTML = rows.slice(0, 50).map(r => `
      <tr>
        <td>${UI.formatTanggal(r.tanggal)}</td>
        <td><span class="badge-code">${UI.escapeHtml(r.kode_barang)}</span> ${UI.escapeHtml(r.nama_barang)}</td>
        <td>${UI.escapeHtml(r.lokasi_asal)}</td>
        <td class="font-semibold text-primary">${UI.escapeHtml(r.lokasi_tujuan)}</td>
        <td><small>${UI.escapeHtml(r.catatan || "-")} (${UI.escapeHtml(r.user_input || "-")})</small></td>
      </tr>
    `).join("");
  }
};
