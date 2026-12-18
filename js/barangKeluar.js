/**
 * Modul Transaksi Barang Keluar (Single & Multi-Item Surat Jalan) & Pelacakan Tujuan
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const BarangKeluarModule = {
  searchTerm: "",
  startDate: "",
  endDate: "",
  filterTujuan: "all",
  barangSearchTerm: "",
  draftItems: [], // Daftar item pada Surat Jalan aktif
  isSubmitting: false,

  init() {
    const tanggalInput = document.getElementById("keluar-form-tanggal");
    if (tanggalInput) {
      tanggalInput.value = UI.getLocalDateISO();
    }

    const barangSelect = document.getElementById("keluar-form-barang");
    const jumlahInput = document.getElementById("keluar-form-jumlah");

    if (barangSelect) {
      barangSelect.addEventListener("change", () => this.updateStockValidation());
    }
    const barangSearchInput = document.getElementById("keluar-barang-search");
    if (barangSearchInput) {
      barangSearchInput.addEventListener("input", e => {
        const selectedBefore = barangSelect?.value || "";
        this.barangSearchTerm = e.target.value;
        this.populateBarangSelect();

        if (selectedBefore && barangSelect?.value !== selectedBefore) {
          const jumlahInput = document.getElementById("keluar-form-jumlah");
          if (jumlahInput) jumlahInput.value = "";
          this.updateStockValidation();
        }
      });
    }
    if (jumlahInput) {
      jumlahInput.addEventListener("input", () => this.updateStockValidation());
    }

    const searchInput = document.getElementById("keluar-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", e => {
        this.searchTerm = e.target.value.toLowerCase();
        this.renderHistoryTable();
      });
    }

    const startDateInput = document.getElementById("keluar-filter-start");
    const endDateInput = document.getElementById("keluar-filter-end");
    const tujuanSelect = document.getElementById("keluar-filter-tujuan");

    if (startDateInput) {
      startDateInput.addEventListener("change", e => {
        this.startDate = e.target.value;
        this.renderHistoryTable();
      });
    }
    if (endDateInput) {
      endDateInput.addEventListener("change", e => {
        this.endDate = e.target.value;
        this.renderHistoryTable();
      });
    }
    if (tujuanSelect) {
      tujuanSelect.addEventListener("change", e => {
        this.filterTujuan = e.target.value;
        this.renderHistoryTable();
      });
    }
  },

  async refreshSuratJalanPreview() {
    const sjInput = document.getElementById("keluar-form-sj");
    if (!sjInput || sjInput.value) return;
    const now = UI.getLocalDateISO();
    sjInput.placeholder = `Otomatis (SJ-OUT/${now.slice(0, 7).replace("-", "/")}/XXXX)`;
  },

  render() {
    this.populateBarangSelect();
    this.populateTujuanFilter();
    this.refreshSuratJalanPreview();
    this.renderDraftItems();
    this.renderHistoryTable();
  },

  populateBarangSelect() {
    const barangList = db.getActiveBarang({ onlyInventory: true });
    const selectEl = document.getElementById("keluar-form-barang");
    if (!selectEl) return;

    const prevValue = selectEl.value;
    const filteredBarang = this.filterBarangOptions(barangList, this.barangSearchTerm);
    const resultLabel = this.barangSearchTerm.trim()
      ? `${filteredBarang.length} dari ${barangList.length}`
      : `${barangList.length}`;
    let html = `<option value="">-- Pilih Barang (${resultLabel} Barang) --</option>`;
    if (this.barangSearchTerm.trim() && filteredBarang.length === 0) {
      html += `<option value="" disabled>Tidak ada barang yang cocok</option>`;
    }
    filteredBarang.forEach(b => {
      const isOutOfStock = Number(b.stok) <= 0;
      const isSelected = prevValue && Number(prevValue) === Number(b.id) ? "selected" : "";
      html += `
        <option value="${Number(b.id)}" ${isOutOfStock ? "disabled" : ""} ${isSelected}>
          [${UI.escapeHtml(b.kode)}] ${UI.escapeHtml(b.nama)} (${isOutOfStock ? "STOK HABIS" : `Tersedia: ${Number(b.stok)} ${UI.escapeHtml(b.satuan)}`})
        </option>
      `;
    });
    selectEl.innerHTML = html;
  },

  filterBarangOptions(barangList, searchTerm = "") {
    const query = String(searchTerm || "").trim().toLowerCase();
    if (!query) return barangList;

    return barangList.filter(barang => [
      barang.kode,
      barang.nama,
      barang.nama_barang,
      barang.merek,
      barang.kategori,
      barang.kategori_nama,
      barang.barcode
    ].some(value => String(value || "").toLowerCase().includes(query)));
  },

  populateTujuanFilter() {
    const allKeluar = db.getAll("barang_keluar");
    const uniqueDestinations = [...new Set(allKeluar.map(k => k.tujuan).filter(Boolean))].sort();

    const selectEl = document.getElementById("keluar-filter-tujuan");
    if (!selectEl) return;

    const currentVal = selectEl.value;
    selectEl.innerHTML = `<option value="all">Semua Tujuan / Cabang / Proyek</option>` +
      uniqueDestinations.map(dest => `<option value="${UI.escapeHtml(dest)}">${UI.escapeHtml(dest)}</option>`).join("");
    selectEl.value = currentVal || "all";
  },

  getDraftQtyForBarang(barangId) {
    const found = this.draftItems.find(it => Number(it.barang_id) === Number(barangId));
    return found ? Number(found.jumlah) : 0;
  },

  updateStockValidation() {
    const barangId = document.getElementById("keluar-form-barang").value;
    const qtyInput = document.getElementById("keluar-form-jumlah");
    const qty = Number(qtyInput.value) || 0;
    const warningBox = document.getElementById("keluar-stock-warning");
    const unitLabel = document.getElementById("keluar-unit-label");
    const submitBtn = document.getElementById("keluar-submit-btn");

    if (!barangId) {
      if (warningBox) warningBox.style.display = "none";
      if (unitLabel) unitLabel.innerText = "unit";
      if (submitBtn) submitBtn.removeAttribute("disabled");
      return;
    }

    const b = db.getById("barang", barangId);
    if (!b) return;

    if (unitLabel) unitLabel.innerText = b.satuan;
    const alreadyInDraft = this.getDraftQtyForBarang(barangId);
    const totalRequested = qty + alreadyInDraft;
    const stockAvail = Number(b.stok);

    if (totalRequested > stockAvail) {
      if (warningBox) {
        warningBox.style.display = "block";
        warningBox.className = "alert-box alert-box-danger";
        warningBox.innerHTML = `
          <strong>⚠️ Stok Tidak Mencukupi!</strong>
          Permintaan keluar (${totalRequested} ${UI.escapeHtml(b.satuan)}) melebihi stok tersedia (<strong>${stockAvail} ${UI.escapeHtml(b.satuan)}</strong>).
        `;
      }
      if (submitBtn && this.draftItems.length === 0) submitBtn.setAttribute("disabled", "disabled");
    } else {
      if (warningBox) {
        warningBox.style.display = "block";
        warningBox.className = "alert-box alert-box-success";
        warningBox.innerHTML = `
          <span>✓ Stok mencukupi. Sisa setelah keluar: <strong>${stockAvail - totalRequested} ${UI.escapeHtml(b.satuan)}</strong> (dari total ${stockAvail} ${UI.escapeHtml(b.satuan)}).</span>
        `;
      }
      if (submitBtn) submitBtn.removeAttribute("disabled");
    }
  },

  addItemToDraft() {
    const barangId = document.getElementById("keluar-form-barang").value;
    const qty = Number(document.getElementById("keluar-form-jumlah").value);
    if (!barangId || !Number.isFinite(qty) || qty <= 0) {
      UI.showToast("Peringatan", "Pilih barang dan masukkan jumlah lebih dari 0 terlebih dahulu.", "warning");
      return;
    }

    const b = db.getById("barang", barangId);
    if (!b) return;

    const existing = this.draftItems.find(it => Number(it.barang_id) === Number(barangId));
    const nextQty = (existing ? existing.jumlah : 0) + qty;
    if (nextQty > Number(b.stok)) {
      UI.showToast("Stok Tidak Cukup", `Total permintaan ${b.nama} (${nextQty}) melebihi stok tersedia (${b.stok}).`, "danger");
      return;
    }

    if (existing) {
      existing.jumlah = nextQty;
    } else {
      this.draftItems.push({
        barang_id: Number(b.id),
        kode: b.kode,
        nama: b.nama,
        satuan: b.satuan,
        jumlah: qty
      });
    }

    document.getElementById("keluar-form-barang").value = "";
    document.getElementById("keluar-form-jumlah").value = "";
    const searchInput = document.getElementById("keluar-barang-search");
    if (searchInput) {
      searchInput.value = "";
      this.barangSearchTerm = "";
      this.populateBarangSelect();
    }
    this.updateStockValidation();
    this.renderDraftItems();
  },

  removeDraftItem(barangId) {
    this.draftItems = this.draftItems.filter(it => Number(it.barang_id) !== Number(barangId));
    this.renderDraftItems();
    this.updateStockValidation();
  },

  renderDraftItems() {
    const container = document.getElementById("keluar-draft-container");
    if (!container) return;

    if (this.draftItems.length === 0) {
      container.style.display = "none";
      container.innerHTML = "";
      return;
    }

    container.style.display = "block";
    container.innerHTML = `
      <div class="alert-info-box" style="margin-bottom: 16px;">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <strong>📦 Daftar Barang dalam Surat Jalan Ini (${this.draftItems.length} item)</strong>
        </div>
        <div class="table-responsive">
          <table class="data-table data-table-sm">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Nama Barang</th>
                <th>Jumlah</th>
                <th class="text-center">Hapus</th>
              </tr>
            </thead>
            <tbody>
              ${this.draftItems.map(it => `
                <tr>
                  <td><span class="badge-code">${UI.escapeHtml(it.kode)}</span></td>
                  <td>${UI.escapeHtml(it.nama)}</td>
                  <td class="font-bold text-danger">-${Number(it.jumlah)} ${UI.escapeHtml(it.satuan)}</td>
                  <td class="text-center">
                    <button type="button" class="btn btn-xs btn-outline-primary" onclick="BarangKeluarModule.removeDraftItem(${Number(it.barang_id)})">Hapus</button>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  },

  async submitForm(e) {
    if (e) e.preventDefault();
    if (this.isSubmitting) return;

    const barang_id = document.getElementById("keluar-form-barang").value;
    const tanggal = document.getElementById("keluar-form-tanggal").value;
    const jumlah = Number(document.getElementById("keluar-form-jumlah").value);
    const tujuan = document.getElementById("keluar-form-tujuan").value.trim();
    const alamat_tujuan = document.getElementById("keluar-form-alamat").value.trim();
    const penerima = document.getElementById("keluar-form-penerima").value.trim();
    let no_surat_jalan = document.getElementById("keluar-form-sj").value.trim();
    const keterangan = document.getElementById("keluar-form-keterangan").value.trim();

    if (!tanggal || !tujuan || !penerima) {
      UI.showToast("Peringatan", "Tanggal, Tujuan, dan Nama Penerima wajib diisi!", "warning");
      return;
    }

    const itemsToProcess = [...this.draftItems];
    if (barang_id && Number.isFinite(jumlah) && jumlah > 0) {
      const existing = itemsToProcess.find(it => Number(it.barang_id) === Number(barang_id));
      if (existing) existing.jumlah += jumlah;
      else itemsToProcess.push({ barang_id: Number(barang_id), jumlah });
    }

    if (itemsToProcess.length === 0) {
      UI.showToast("Peringatan", "Pilih minimal 1 barang dan jumlah keluar lebih dari 0!", "warning");
      return;
    }

    const submitBtn = document.getElementById("keluar-submit-btn");
    this.isSubmitting = true;
    UI.setButtonLoading(submitBtn, true, "Memproses...");

    try {
      if (!no_surat_jalan) {
        no_surat_jalan = await db.generateDocumentNumber("SJ");
      }

      const res = await db.tambahBarangKeluarMulti(
        { tanggal, tujuan, alamat_tujuan, penerima, no_surat_jalan, keterangan },
        itemsToProcess
      );

      const finalSjNo = res?.surat_jalan?.no_surat_jalan || no_surat_jalan;
      UI.showToast(
        "Barang Berhasil Dikeluarkan",
        `${itemsToProcess.length} item dikeluarkan ke ${tujuan} (${finalSjNo}).`,
        "success"
      );

      this.openSuratJalanByNo(finalSjNo);

      this.draftItems = [];
      this.renderDraftItems();
      document.getElementById("keluar-form-barang").value = "";
      document.getElementById("keluar-form-jumlah").value = "";
      document.getElementById("keluar-form-tujuan").value = "";
      document.getElementById("keluar-form-alamat").value = "";
      document.getElementById("keluar-form-penerima").value = "";
      document.getElementById("keluar-form-sj").value = "";
      document.getElementById("keluar-form-keterangan").value = "";
      this.populateBarangSelect();
      this.populateTujuanFilter();
      this.updateStockValidation();
      this.renderHistoryTable();
      if (typeof Dashboard !== "undefined") Dashboard.render();
    } catch (err) {
      UI.showToast("Transaksi Gagal", err.message, "danger");
    } finally {
      this.isSubmitting = false;
      UI.setButtonLoading(submitBtn, false);
    }
  },

  renderHistoryTable() {
    let items = db.getAll("barang_keluar").slice();
    const barangList = db.getAll("barang");
    const users = db.getAll("users");

    const barangMap = {};
    barangList.forEach(b => { barangMap[b.id] = b; });

    const userMap = {};
    users.forEach(u => { userMap[u.id] = u.nama; });

    if (this.startDate) {
      items = items.filter(k => k.tanggal >= this.startDate);
    }
    if (this.endDate) {
      items = items.filter(k => k.tanggal <= this.endDate);
    }
    if (this.filterTujuan !== "all") {
      items = items.filter(k => k.tujuan === this.filterTujuan);
    }
    if (this.searchTerm) {
      items = items.filter(k => {
        const b = barangMap[k.barang_id] || {};
        return (
          (b.nama && b.nama.toLowerCase().includes(this.searchTerm)) ||
          (b.kode && b.kode.toLowerCase().includes(this.searchTerm)) ||
          (k.nama_barang && k.nama_barang.toLowerCase().includes(this.searchTerm)) ||
          (k.tujuan && k.tujuan.toLowerCase().includes(this.searchTerm)) ||
          (k.penerima && k.penerima.toLowerCase().includes(this.searchTerm)) ||
          (k.no_surat_jalan && k.no_surat_jalan.toLowerCase().includes(this.searchTerm))
        );
      });
    }

    items.sort((a, b) => new Date(b.created_at || b.tanggal) - new Date(a.created_at || a.tanggal));

    const tbody = document.getElementById("keluar-table-body");
    const countEl = document.getElementById("keluar-total-count");

    if (countEl) countEl.innerText = `${items.length} Riwayat Pengeluaran`;
    if (!tbody) return;

    if (items.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="text-center py-4 text-muted">
            Tidak ada data transaksi barang keluar yang sesuai filter.
          </td>
        </tr>
      `;
      return;
    }

    let html = "";
    items.forEach((item, index) => {
      const b = barangMap[item.barang_id] || {
        nama: item.nama_barang || "Barang Dihapus",
        satuan: "unit",
        kode: item.kode_barang || "-"
      };
      const petugas = userMap[item.user_id] || item.user_input || "Staff Gudang";

      html += `
        <tr>
          <td class="text-muted font-mono">${index + 1}</td>
          <td><div class="fw-medium">${UI.formatTanggal(item.tanggal)}</div></td>
          <td>
            <div class="fw-semibold text-dark">${UI.escapeHtml(b.nama)}</div>
            <small class="badge-code">${UI.escapeHtml(b.kode)}</small>
          </td>
          <td><span class="stock-num text-danger font-bold">-${Number(item.jumlah)} ${UI.escapeHtml(b.satuan)}</span></td>
          <td>
            <div class="destination-badge">🏢 ${UI.escapeHtml(item.tujuan)}</div>
            <small class="text-muted d-block">${UI.escapeHtml(item.alamat_tujuan || "-")}</small>
          </td>
          <td>
            <div class="fw-medium">👤 ${UI.escapeHtml(item.penerima)}</div>
            <small class="text-muted">Oleh: ${UI.escapeHtml(petugas)}</small>
          </td>
          <td><span class="badge-doc">${UI.escapeHtml(item.no_surat_jalan)}</span></td>
          <td>
            <button type="button" class="btn btn-sm btn-outline-primary" title="Cetak Surat Jalan" onclick="BarangKeluarModule.openSuratJalanModal(${Number(item.id)})">
              🖨️ Surat Jalan
            </button>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html;
  },

  openSuratJalanByNo(noSuratJalan) {
    const trx = db.getAll("barang_keluar").find(k => k.no_surat_jalan === noSuratJalan);
    if (trx) this.openSuratJalanModal(trx.id);
  },

  openSuratJalanModal(transaksiId) {
    const trx = db.getById("barang_keluar", transaksiId);
    if (!trx) return;

    const sameSjItems = db.getAll("barang_keluar").filter(
      k => (trx.surat_jalan_id && Number(k.surat_jalan_id) === Number(trx.surat_jalan_id)) ||
           (trx.no_surat_jalan && k.no_surat_jalan === trx.no_surat_jalan)
    );
    const lines = sameSjItems.length > 0 ? sameSjItems : [trx];
    const user = db.getById("users", trx.user_id) || { nama: trx.user_input || "Staff Gudang" };

    const modalContent = document.getElementById("surat-jalan-modal-body");
    if (!modalContent) return;

    const rowsHtml = lines.map((line, i) => {
      const b = db.getById("barang", line.barang_id) || {
        nama: line.nama_barang || "-",
        kode: line.kode_barang || "-",
        satuan: "UNIT",
        deskripsi: ""
      };
      return `
        <tr>
          <td style="text-align: center;">${i + 1}</td>
          <td class="font-mono font-bold">${UI.escapeHtml(b.kode)}</td>
          <td>
            <div class="font-bold">${UI.escapeHtml(b.nama)}</div>
            <small style="color: #475569;">${UI.escapeHtml(b.deskripsi || "")}</small>
          </td>
          <td style="text-align: center; font-size: 16px; font-weight: bold;">${Number(line.jumlah)}</td>
          <td style="text-align: center;">${UI.escapeHtml((b.satuan || "UNIT").toUpperCase())}</td>
        </tr>
      `;
    }).join("");

    modalContent.innerHTML = `
      <div id="printable-surat-jalan" class="surat-jalan-document">
        <div class="sj-header">
          <div class="sj-company-logo">
            <h2 class="sj-company-name">PT. TEKNOLOGI HANDAL NUSANTARA</h2>
            <div class="sj-company-tagline">Solusi Teknologi Informasi, Infrastruktur Jaringan & Komputasi Handal</div>
            <div class="sj-company-address">Gedung Cyber Nusantara Lt. 5, Jl. Rasuna Said Kav. 8, Jakarta Selatan 12950 | Telp: (021) 5290-8800</div>
          </div>
          <div class="sj-title-box">
            <h3 class="sj-doc-title">SURAT JALAN</h3>
            <div class="sj-doc-number">NO: <strong>${UI.escapeHtml(trx.no_surat_jalan)}</strong></div>
            <div class="sj-doc-date">Tanggal: ${UI.formatTanggal(trx.tanggal, true)}</div>
          </div>
        </div>

        <div class="sj-divider"></div>

        <div class="sj-recipient-grid">
          <div class="sj-recipient-col">
            <div class="sj-label">Tujuan Pengiriman / Cabang:</div>
            <div class="sj-val font-bold">${UI.escapeHtml(trx.tujuan)}</div>
            <div class="sj-label mt-2">Alamat Lengkap:</div>
            <div class="sj-val">${UI.escapeHtml(trx.alamat_tujuan || "-")}</div>
          </div>
          <div class="sj-recipient-col">
            <div class="sj-label">Nama Penerima / Penanggung Jawab:</div>
            <div class="sj-val font-bold">👤 ${UI.escapeHtml(trx.penerima)}</div>
            <div class="sj-label mt-2">Keterangan / Keperluan:</div>
            <div class="sj-val">${UI.escapeHtml(trx.keterangan || "Operasional Perusahaan")}</div>
          </div>
        </div>

        <div class="sj-table-wrapper mt-4">
          <table class="sj-table">
            <thead>
              <tr>
                <th style="width: 50px;">NO</th>
                <th style="width: 130px;">KODE BARANG</th>
                <th>NAMA BARANG & SPESIFIKASI</th>
                <th style="width: 100px; text-align: center;">JUMLAH</th>
                <th style="width: 90px; text-align: center;">SATUAN</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>

        <div class="sj-notes">
          <strong>Catatan:</strong> Barang yang tercantum di atas telah diperiksa dalam kondisi baik dan lengkap sesuai pesanan. Harap menandatangani dan membubuhi stempel resmi pada lembar ini.
        </div>

        <div class="sj-signature-grid">
          <div class="sj-sig-box">
            <div class="sj-sig-title">Diserahkan Oleh (Gudang):</div>
            <div class="sj-sig-space"></div>
            <div class="sj-sig-name">( ${UI.escapeHtml(user.nama)} )</div>
            <div class="sj-sig-role">Logistik & Inventory THN</div>
          </div>
          <div class="sj-sig-box">
            <div class="sj-sig-title">Pengemudi / Ekspedisi:</div>
            <div class="sj-sig-space"></div>
            <div class="sj-sig-name">( ............................................ )</div>
            <div class="sj-sig-role">Driver / Kurir</div>
          </div>
          <div class="sj-sig-box">
            <div class="sj-sig-title">Diterima Oleh:</div>
            <div class="sj-sig-space"></div>
            <div class="sj-sig-name">( ${UI.escapeHtml(trx.penerima)} )</div>
            <div class="sj-sig-role">Penerima Resmi Tujuan</div>
          </div>
        </div>
      </div>
    `;

    UI.openModal("surat-jalan-modal");
  },

  printSuratJalan() {
    window.print();
  }
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = BarangKeluarModule;
}
