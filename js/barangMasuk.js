/**
 * Modul Transaksi Barang Masuk (Pengadaan & Restok)
 * PT. TEKNOLOGI HANDAL NUSANTARA
 */

const BarangMasukModule = {
  searchTerm: "",
  startDate: "",
  endDate: "",
  isSubmitting: false,

  init() {
    const tanggalInput = document.getElementById("masuk-form-tanggal");
    if (tanggalInput) {
      tanggalInput.value = UI.getLocalDateISO();
    }

    const searchInput = document.getElementById("masuk-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", e => {
        this.searchTerm = e.target.value.toLowerCase();
        this.renderHistoryTable();
      });
    }

    const startDateInput = document.getElementById("masuk-filter-start");
    const endDateInput = document.getElementById("masuk-filter-end");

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

    const barangSelect = document.getElementById("masuk-form-barang");
    if (barangSelect) {
      barangSelect.addEventListener("change", e => {
        this.updateSelectedBarangInfo(e.target.value);
      });
    }
  },

  render() {
    this.populateBarangSelect();
    this.renderHistoryTable();
  },

  populateBarangSelect(selectedId = null) {
    const barangList = db.getActiveBarang({ onlyInventory: true });
    const selectEl = document.getElementById("masuk-form-barang");
    if (!selectEl) return;

    const prevValue = selectedId !== null ? String(selectedId) : selectEl.value;
    let html = `<option value="">-- Pilih Barang yang Akan Direstok (${barangList.length} Barang) --</option>`;
    barangList.forEach(b => {
      const isSelected = prevValue && Number(prevValue) === Number(b.id) ? "selected" : "";
      html += `
        <option value="${Number(b.id)}" ${isSelected}>
          [${UI.escapeHtml(b.kode)}] ${UI.escapeHtml(b.nama)} (Sisa: ${Number(b.stok)} ${UI.escapeHtml(b.satuan)})
        </option>
      `;
    });
    selectEl.innerHTML = html;

    if (prevValue) {
      this.updateSelectedBarangInfo(prevValue);
    }
  },

  updateSelectedBarangInfo(barangId) {
    const infoBox = document.getElementById("masuk-selected-info");
    const unitLabel = document.getElementById("masuk-unit-label");
    if (!barangId) {
      if (infoBox) infoBox.style.display = "none";
      if (unitLabel) unitLabel.innerText = "unit";
      return;
    }

    const b = db.getById("barang", barangId);
    if (!b) return;

    if (unitLabel) unitLabel.innerText = b.satuan;
    if (infoBox) {
      infoBox.style.display = "block";
      infoBox.innerHTML = `
        <div class="alert-info-box">
          <span>Stok saat ini: <strong>${Number(b.stok)} ${UI.escapeHtml(b.satuan)}</strong></span> |
          <span>Batas Minimum: <strong>${Number(b.stok_minimum ?? 5)} ${UI.escapeHtml(b.satuan)}</strong></span> |
          <span>Lokasi: <strong>${UI.escapeHtml(b.lokasi || "-")}</strong></span>
        </div>
      `;
    }
  },

  async quickRestock(barangId) {
    if (!Auth.isOperator()) {
      UI.showToast("Akses Ditolak", "Hanya Admin atau Administrator yang dapat mencatat barang masuk.", "warning");
      return;
    }
    Navigation.switchTab("barang-masuk");
    setTimeout(async () => {
      this.populateBarangSelect(barangId);
      const qtyInput = document.getElementById("masuk-form-jumlah");
      if (qtyInput) {
        qtyInput.focus();
        qtyInput.value = "10";
      }
      const docInput = document.getElementById("masuk-form-dokumen");
      if (docInput && !docInput.value) {
        try {
          docInput.value = await db.generateDocumentNumber("PO");
        } catch {
          docInput.value = "";
        }
      }
    }, 80);
  },

  async submitForm(e) {
    if (e) e.preventDefault();
    if (this.isSubmitting) return;

    const barang_id = document.getElementById("masuk-form-barang").value;
    const tanggal = document.getElementById("masuk-form-tanggal").value;
    const jumlahRaw = document.getElementById("masuk-form-jumlah").value;
    const jumlah = Number(jumlahRaw);
    const supplier = document.getElementById("masuk-form-supplier").value.trim();
    let no_dokumen = document.getElementById("masuk-form-dokumen").value.trim();
    const keterangan = document.getElementById("masuk-form-keterangan").value.trim();

    if (!barang_id) {
      UI.showToast("Peringatan", "Silakan pilih barang terlebih dahulu!", "warning");
      return;
    }
    if (!Number.isFinite(jumlah) || jumlah <= 0) {
      UI.showToast("Peringatan", "Jumlah barang masuk harus lebih dari 0!", "warning");
      return;
    }
    if (!tanggal) {
      UI.showToast("Peringatan", "Tanggal transaksi wajib diisi!", "warning");
      return;
    }

    const submitBtn = document.querySelector("#form-barang-masuk button[type='submit']");
    this.isSubmitting = true;
    UI.setButtonLoading(submitBtn, true, "Menyimpan...");

    try {
      if (!no_dokumen) {
        no_dokumen = await db.generateDocumentNumber("PO");
      }

      const res = await db.tambahBarangMasuk({
        barang_id,
        tanggal,
        jumlah,
        supplier,
        no_dokumen,
        keterangan
      });

      const barang = db.getById("barang", barang_id);
      UI.showToast(
        "Stok Berhasil Ditambahkan",
        `Berhasil menambah ${jumlah} ${barang.satuan} untuk ${barang.nama}. Total stok sekarang: ${res.newStock} ${barang.satuan}.`,
        "success"
      );

      document.getElementById("masuk-form-jumlah").value = "";
      document.getElementById("masuk-form-supplier").value = "";
      document.getElementById("masuk-form-dokumen").value = "";
      document.getElementById("masuk-form-keterangan").value = "";
      this.populateBarangSelect("");

      this.renderHistoryTable();
      if (typeof Dashboard !== "undefined") Dashboard.render();
    } catch (err) {
      UI.showToast("Gagal", err.message, "danger");
    } finally {
      this.isSubmitting = false;
      UI.setButtonLoading(submitBtn, false);
    }
  },

  renderHistoryTable() {
    let items = db.getAll("barang_masuk").slice();
    const barangList = db.getAll("barang");
    const users = db.getAll("users");

    const barangMap = {};
    barangList.forEach(b => { barangMap[b.id] = b; });

    const userMap = {};
    users.forEach(u => { userMap[u.id] = u.nama; });

    if (this.startDate) {
      items = items.filter(m => m.tanggal >= this.startDate);
    }
    if (this.endDate) {
      items = items.filter(m => m.tanggal <= this.endDate);
    }

    if (this.searchTerm) {
      items = items.filter(m => {
        const b = barangMap[m.barang_id] || {};
        return (
          (b.nama && b.nama.toLowerCase().includes(this.searchTerm)) ||
          (b.kode && b.kode.toLowerCase().includes(this.searchTerm)) ||
          (m.nama_barang && m.nama_barang.toLowerCase().includes(this.searchTerm)) ||
          (m.supplier && m.supplier.toLowerCase().includes(this.searchTerm)) ||
          (m.no_dokumen && m.no_dokumen.toLowerCase().includes(this.searchTerm))
        );
      });
    }

    items.sort((a, b) => new Date(b.created_at || b.tanggal) - new Date(a.created_at || a.tanggal));

    const tbody = document.getElementById("masuk-table-body");
    const countEl = document.getElementById("masuk-total-count");

    if (countEl) countEl.innerText = `${items.length} Riwayat Penerimaan`;
    if (!tbody) return;

    if (items.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="text-center py-4 text-muted">
            Tidak ada riwayat barang masuk yang sesuai kriteria.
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
      const petugas = userMap[item.user_id] || item.user_input || "Operator";

      html += `
        <tr>
          <td class="text-muted font-mono">${index + 1}</td>
          <td><div class="fw-medium">${UI.formatTanggal(item.tanggal)}</div></td>
          <td>
            <div class="fw-semibold text-dark">${UI.escapeHtml(b.nama)}</div>
            <small class="badge-code">${UI.escapeHtml(b.kode)}</small>
          </td>
          <td><span class="stock-num text-success font-bold">+${Number(item.jumlah)} ${UI.escapeHtml(b.satuan)}</span></td>
          <td><div class="supplier-name font-medium">🏢 ${UI.escapeHtml(item.supplier || "-")}</div></td>
          <td><span class="badge-doc">${UI.escapeHtml(item.no_dokumen || "-")}</span></td>
          <td>
            <div class="small text-muted">${UI.escapeHtml(item.keterangan || "-")}</div>
            <small class="text-secondary"><span class="badge-dot bg-blue"></span> ${UI.escapeHtml(petugas)}</small>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html;
  }
};
