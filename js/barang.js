/**
 * Modul Master Data Barang, Katalog Stok, & Pelacakan Tujuan
 * PT. TEKNOLOGI HANDAL NUSANTARA / EVENTORI
 */

const BarangModule = {
  currentPage: 1,
  pageSize: 25,
  searchTerm: "",
  selectedKategori: "all",
  selectedMerek: "all",
  selectedJenis: "INV",
  selectedStatus: "all",
  sortColumn: "id",
  sortDirection: "asc",
  pendingFotoFile: null,
  isSubmitting: false,

  init() {
    const searchInput = document.getElementById("barang-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", e => {
        this.searchTerm = e.target.value.toLowerCase().trim();
        this.currentPage = 1;
        this.renderTable();
      });

      // Dukungan scan barcode USB (Enter langsung membuka detail jika kode/barcode cocok persis)
      searchInput.addEventListener("keydown", e => {
        if (e.key === "Enter" && this.searchTerm) {
          const exact = db.getByBarcode(this.searchTerm) || db.getByKode(this.searchTerm);
          if (exact) {
            e.preventDefault();
            this.showDetail(exact.id);
          }
        }
      });
    }

    const filterKategori = document.getElementById("barang-filter-kategori");
    if (filterKategori) {
      filterKategori.addEventListener("change", e => {
        this.selectedKategori = e.target.value;
        this.currentPage = 1;
        this.renderTable();
      });
    }

    const filterMerek = document.getElementById("barang-filter-merek");
    if (filterMerek) {
      filterMerek.addEventListener("change", e => {
        this.selectedMerek = e.target.value;
        this.currentPage = 1;
        this.renderTable();
      });
    }

    const filterJenis = document.getElementById("barang-filter-jenis");
    if (filterJenis) {
      filterJenis.addEventListener("change", e => {
        this.selectedJenis = e.target.value;
        this.currentPage = 1;
        this.renderTable();
      });
    }

    const filterStatus = document.getElementById("barang-filter-status");
    if (filterStatus) {
      filterStatus.addEventListener("change", e => {
        this.selectedStatus = e.target.value;
        this.currentPage = 1;
        this.renderTable();
      });
    }

    const pageSizeSelect = document.getElementById("barang-page-size");
    if (pageSizeSelect) {
      pageSizeSelect.addEventListener("change", e => {
        this.pageSize = parseInt(e.target.value, 10) || 25;
        this.currentPage = 1;
        this.renderTable();
      });
    }

    const fotoInput = document.getElementById("form-barang-foto-file");
    if (fotoInput) {
      fotoInput.addEventListener("change", e => {
        const file = e.target.files[0];
        if (!file) return;

        const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
        if (!allowed.includes(file.type)) {
          UI.showToast("Format Tidak Didukung", "Gunakan gambar JPG, PNG, WEBP, atau GIF.", "warning");
          fotoInput.value = "";
          return;
        }
        if (file.size > 2 * 1024 * 1024) {
          UI.showToast("Ukuran Terlalu Besar", "Maksimal ukuran gambar adalah 2 MB.", "warning");
          fotoInput.value = "";
          return;
        }

        this.pendingFotoFile = file;
        const reader = new FileReader();
        reader.onload = event => {
          const previewEl = document.getElementById("form-barang-foto-preview");
          if (previewEl) {
            previewEl.src = event.target.result;
            previewEl.style.display = "block";
          }
        };
        reader.readAsDataURL(file);
      });
    }
  },

  render() {
    this.populateDropdowns();
    this.renderTable();
  },

  populateDropdowns() {
    const categories = db.getAll("kategori");
    const filterKatSelect = document.getElementById("barang-filter-kategori");
    const formKatSelect = document.getElementById("form-barang-kategori");

    if (filterKatSelect) {
      const currentVal = filterKatSelect.value;
      filterKatSelect.innerHTML = `<option value="all">Semua Kategori (${categories.length})</option>` +
        categories.map(k => `<option value="${Number(k.id)}">${UI.escapeHtml(k.nama)}</option>`).join("");
      filterKatSelect.value = currentVal || "all";
    }

    if (formKatSelect) {
      formKatSelect.innerHTML = `<option value="">-- Pilih Kategori --</option>` +
        categories.map(k => `<option value="${Number(k.id)}">${UI.escapeHtml(k.nama)}</option>`).join("");
    }

    const brands = db.getAllBrands();
    const filterMerekSelect = document.getElementById("barang-filter-merek");
    if (filterMerekSelect) {
      const currentBrand = filterMerekSelect.value;
      filterMerekSelect.innerHTML = `<option value="all">Semua Merek (${brands.length})</option>` +
        brands.map(b => `<option value="${UI.escapeHtml(b)}">${UI.escapeHtml(b)}</option>`).join("");
      filterMerekSelect.value = currentBrand || "all";
    }
  },

  generateNextCode() {
    const barangList = db.getAll("barang");
    const maxNum = barangList.reduce((max, b) => {
      const match = String(b.kode || "").match(/^(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        return num > max ? num : max;
      }
      return max;
    }, 101600);

    return String(maxNum + 1);
  },

  getFilteredData() {
    let items = db.getBarangWithDetails();

    if (this.selectedJenis === "INV") {
      items = items.filter(b => b.jenis === "INV" || !b.jenis);
    } else if (this.selectedJenis === "NON_SVC") {
      items = items.filter(b => b.jenis === "NON" || b.jenis === "SVC");
    }

    if (this.searchTerm) {
      const q = this.searchTerm;
      items = items.filter(b =>
        (b.kode && String(b.kode).toLowerCase().includes(q)) ||
        (b.nama && b.nama.toLowerCase().includes(q)) ||
        (b.merek && b.merek.toLowerCase().includes(q)) ||
        (b.kategori_nama && b.kategori_nama.toLowerCase().includes(q)) ||
        (b.barcode && String(b.barcode).toLowerCase().includes(q)) ||
        (b.deskripsi && b.deskripsi.toLowerCase().includes(q)) ||
        (b.lokasi && b.lokasi.toLowerCase().includes(q))
      );
    }

    if (this.selectedKategori !== "all") {
      items = items.filter(b => Number(b.kategori_id) === Number(this.selectedKategori));
    }

    if (this.selectedMerek !== "all") {
      items = items.filter(b => b.merek === this.selectedMerek);
    }

    if (this.selectedStatus !== "all") {
      items = items.filter(b => b.status === this.selectedStatus);
    }

    items.sort((a, b) => {
      const valA = a[this.sortColumn];
      const valB = b[this.sortColumn];

      if (typeof valA === "string") {
        return this.sortDirection === "asc"
          ? String(valA || "").localeCompare(String(valB || ""))
          : String(valB || "").localeCompare(String(valA || ""));
      }
      return this.sortDirection === "asc"
        ? (Number(valA) || 0) - (Number(valB) || 0)
        : (Number(valB) || 0) - (Number(valA) || 0);
    });

    return items;
  },

  sortBy(column) {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === "asc" ? "desc" : "asc";
    } else {
      this.sortColumn = column;
      this.sortDirection = "asc";
    }
    this.renderTable();
  },

  renderTable() {
    const items = this.getFilteredData();
    const tbody = document.getElementById("barang-table-body");
    const countEl = document.getElementById("barang-total-count");

    if (countEl) {
      countEl.innerText = `${items.length.toLocaleString("id-ID")} Barang Ditemukan`;
    }

    if (!tbody) return;

    if (items.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="9" class="text-center py-5 text-muted">
            <div class="empty-state">
              <div style="font-size: 32px; margin-bottom: 8px;">🔍</div>
              <p class="font-medium">Tidak ada data barang yang sesuai dengan filter pencarian.</p>
              <button type="button" class="btn btn-sm btn-outline-primary mt-2" onclick="BarangModule.resetFilters()">Reset Filter</button>
            </div>
          </td>
        </tr>
      `;
      this.renderPagination(0);
      return;
    }

    const totalItems = items.length;
    const totalPages = Math.ceil(totalItems / this.pageSize);
    if (this.currentPage > totalPages) this.currentPage = totalPages || 1;

    const startIndex = (this.currentPage - 1) * this.pageSize;
    const pageItems = items.slice(startIndex, startIndex + this.pageSize);
    const isAdmin = Auth.isAdmin();
    const isOperator = Auth.isOperator();

    let html = "";
    pageItems.forEach((b, index) => {
      const rowNum = startIndex + index + 1;
      const safeNama = UI.escapeHtml(b.nama);
      const safeKode = UI.escapeHtml(b.kode);
      const safeKat = UI.escapeHtml(b.kategori_nama);
      const safeMerek = UI.escapeHtml(b.merek);
      const safeLokasi = UI.escapeHtml(b.lokasi || "Gudang Utama");
      const safeSatuan = UI.escapeHtml(b.satuan);
      const itemId = Number(b.id);

      const resolvedImg = db.resolveImageUrl(b.foto);
      let avatarIcon = "";
      if (resolvedImg) {
        avatarIcon = `<img src="${UI.escapeHtml(resolvedImg)}" alt="${safeNama}" class="item-img-thumb" />`;
      } else {
        if (b.foto && b.foto.startsWith("storage:")) {
          db.preloadSignedImageUrl(b.foto).then(url => {
            if (url) this.renderTable();
          });
        }
        const initials = (b.merek && b.merek !== "-")
          ? b.merek.substring(0, 2).toUpperCase()
          : (b.nama || "BR").substring(0, 2).toUpperCase();
        avatarIcon = `<div class="item-icon-thumb" title="${safeKat}"><span>${UI.escapeHtml(initials)}</span></div>`;
      }

      let hargaHtml = "";
      if (b.harga_jual && Number(b.harga_jual) > 0) {
        hargaHtml = `<div class="font-bold text-success font-mono">${UI.formatRupiah(b.harga_jual)}</div>`;
      } else {
        hargaHtml = `
          <button type="button" class="btn btn-xs btn-outline-primary" style="font-size: 11px; padding: 3px 8px;" onclick="BarangModule.openPenawaranModal(${itemId})" title="Klik untuk meminta penawaran harga resmi">
            💬 Minta Penawaran
          </button>
        `;
      }

      const merekHtml = (b.merek && b.merek !== "-")
        ? `<span class="badge" style="background: #e0f2fe; color: #0369a1; font-size: 11px; font-weight: 600;">${safeMerek}</span>`
        : `<span class="text-muted" style="font-size: 11px;">-</span>`;

      let satuanSub = safeSatuan;
      if (b.satuan_2 && b.rasio_satuan_2) {
        satuanSub += ` (1 ${UI.escapeHtml(b.satuan_2)} = ${Number(b.rasio_satuan_2)} ${safeSatuan})`;
      }

      html += `
        <tr>
          <td class="text-center text-muted font-mono" style="font-size: 12px;">${rowNum}</td>
          <td><span class="badge-code font-bold font-mono">${safeKode}</span></td>
          <td>
            <div class="d-flex align-items-center gap-2">
              ${avatarIcon}
              <div style="max-width: 360px;">
                <a href="javascript:void(0)" class="item-title-link font-medium" onclick="BarangModule.showDetail(${itemId})" title="${safeNama}">
                  ${safeNama}
                </a>
                <div class="item-specs-sub">Satuan: <strong>${satuanSub}</strong> • Lokasi: ${safeLokasi}</div>
              </div>
            </div>
          </td>
          <td><span class="badge-category">${safeKat}</span></td>
          <td>${merekHtml}</td>
          <td class="text-center">
            <div class="stock-cell">
              <span class="stock-value ${b.stok <= b.stok_minimum ? "stock-warning" : "stock-ok"}">
                ${Number(b.stok).toLocaleString("id-ID")}
              </span>
              <span class="stock-unit">${safeSatuan}</span>
            </div>
          </td>
          <td class="text-right">${hargaHtml}</td>
          <td class="text-center">${UI.getStatusBadge(b.status)}</td>
          <td class="text-center">
            <div class="action-btn-group justify-content-center">
              <button type="button" class="btn-icon" title="Lihat Rincian & Pelacakan Distribusi" onclick="BarangModule.showDetail(${itemId})">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              </button>
              ${isOperator && b.jenis === "INV" ? `
                <button type="button" class="btn-icon btn-icon-success" title="Tambah Stok Masuk" onclick="BarangMasukModule.quickRestock(${itemId})">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
                </button>
              ` : ""}
              ${isAdmin ? `
                <button type="button" class="btn-icon btn-icon-warning" title="Edit Data Barang" onclick="BarangModule.openEditModal(${itemId})">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button type="button" class="btn-icon btn-icon-danger" title="Nonaktifkan Barang" onclick="BarangModule.deleteItem(${itemId})">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              ` : ""}
            </div>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html;
    this.renderPagination(totalItems);
  },

  resetFilters() {
    this.searchTerm = "";
    this.selectedKategori = "all";
    this.selectedMerek = "all";
    this.selectedJenis = "INV";
    this.selectedStatus = "all";
    this.currentPage = 1;

    const s = document.getElementById("barang-search-input");
    if (s) s.value = "";
    const k = document.getElementById("barang-filter-kategori");
    if (k) k.value = "all";
    const m = document.getElementById("barang-filter-merek");
    if (m) m.value = "all";
    const j = document.getElementById("barang-filter-jenis");
    if (j) j.value = "INV";
    const st = document.getElementById("barang-filter-status");
    if (st) st.value = "all";

    this.renderTable();
  },

  renderPagination(totalItems) {
    const container = document.getElementById("barang-pagination");
    if (!container) return;

    const totalPages = Math.ceil(totalItems / this.pageSize);
    if (totalPages <= 1) {
      container.innerHTML = "";
      return;
    }

    let html = `<div class="pagination-wrapper">`;
    html += `
      <button type="button" class="btn-page" ${this.currentPage === 1 ? "disabled" : ""} onclick="BarangModule.changePage(1)" title="Halaman Pertama">&laquo;&laquo;</button>
      <button type="button" class="btn-page" ${this.currentPage === 1 ? "disabled" : ""} onclick="BarangModule.changePage(${this.currentPage - 1})">&laquo; Sebelumnya</button>
    `;

    for (let p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || (p >= this.currentPage - 2 && p <= this.currentPage + 2)) {
        html += `<button type="button" class="btn-page ${p === this.currentPage ? "active" : ""}" onclick="BarangModule.changePage(${p})">${p}</button>`;
      } else if (p === this.currentPage - 3 || p === this.currentPage + 3) {
        html += `<span class="page-ellipsis">...</span>`;
      }
    }

    html += `
      <button type="button" class="btn-page" ${this.currentPage === totalPages ? "disabled" : ""} onclick="BarangModule.changePage(${this.currentPage + 1})">Selanjutnya &raquo;</button>
      <button type="button" class="btn-page" ${this.currentPage === totalPages ? "disabled" : ""} onclick="BarangModule.changePage(${totalPages})" title="Halaman Terakhir">&raquo;&raquo; (${totalPages})</button>
    `;
    html += `</div>`;
    container.innerHTML = html;
  },

  changePage(page) {
    this.currentPage = page;
    this.renderTable();
    window.scrollTo({ top: 120, behavior: "smooth" });
  },

  openAddModal() {
    if (!Auth.isAdmin()) {
      UI.showToast("Akses Ditolak", "Hanya Administrator yang dapat menambah master barang.", "danger");
      return;
    }
    this.pendingFotoFile = null;
    document.getElementById("form-barang-modal-title").innerText = "Tambah Master Barang Baru";
    document.getElementById("form-barang-id").value = "";
    document.getElementById("form-barang-kode").value = this.generateNextCode();
    document.getElementById("form-barang-nama").value = "";
    document.getElementById("form-barang-kategori").value = "";
    document.getElementById("form-barang-merek").value = "";
    document.getElementById("form-barang-jenis").value = "INV";
    document.getElementById("form-barang-satuan").value = "PCS";
    document.getElementById("form-barang-harga").value = "";
    document.getElementById("form-barang-barcode").value = "";
    document.getElementById("form-barang-stok").value = "0";
    document.getElementById("form-barang-stok").removeAttribute("disabled");
    document.getElementById("form-barang-stok-min").value = "5";
    document.getElementById("form-barang-lokasi").value = "Gudang Utama - Suku Cadang";
    document.getElementById("form-barang-deskripsi").value = "";
    document.getElementById("form-barang-foto-base64").value = "";
    const fotoInput = document.getElementById("form-barang-foto-file");
    if (fotoInput) fotoInput.value = "";

    const preview = document.getElementById("form-barang-foto-preview");
    if (preview) {
      preview.src = "";
      preview.style.display = "none";
    }

    UI.openModal("form-barang-modal");
  },

  openEditModal(id) {
    if (!Auth.isAdmin()) {
      UI.showToast("Akses Ditolak", "Hanya Administrator yang dapat mengubah master barang.", "danger");
      return;
    }
    const barang = db.getById("barang", id);
    if (!barang) return;

    this.pendingFotoFile = null;
    document.getElementById("form-barang-modal-title").innerText = `Edit Data Barang: ${barang.kode}`;
    document.getElementById("form-barang-id").value = barang.id;
    document.getElementById("form-barang-kode").value = barang.kode;
    document.getElementById("form-barang-nama").value = barang.nama;
    document.getElementById("form-barang-kategori").value = barang.kategori_id || "";
    document.getElementById("form-barang-merek").value = barang.merek && barang.merek !== "-" ? barang.merek : "";
    document.getElementById("form-barang-jenis").value = barang.jenis || "INV";
    document.getElementById("form-barang-satuan").value = barang.satuan;
    document.getElementById("form-barang-harga").value = barang.harga_jual || "";
    document.getElementById("form-barang-barcode").value = barang.barcode || "";
    document.getElementById("form-barang-stok").value = barang.stok;
    document.getElementById("form-barang-stok").setAttribute("disabled", "disabled");
    document.getElementById("form-barang-stok-min").value = barang.stok_minimum ?? 5;
    document.getElementById("form-barang-lokasi").value = barang.lokasi || "";
    document.getElementById("form-barang-deskripsi").value = barang.deskripsi || "";
    document.getElementById("form-barang-foto-base64").value = barang.foto || "";
    const fotoInput = document.getElementById("form-barang-foto-file");
    if (fotoInput) fotoInput.value = "";

    const preview = document.getElementById("form-barang-foto-preview");
    if (preview) {
      const resolved = db.resolveImageUrl(barang.foto);
      if (resolved) {
        preview.src = resolved;
        preview.style.display = "block";
      } else {
        preview.src = "";
        preview.style.display = "none";
      }
    }

    UI.openModal("form-barang-modal");
  },

  async saveItem(e) {
    if (e) e.preventDefault();
    if (this.isSubmitting) return;

    const id = document.getElementById("form-barang-id").value;
    const kode = document.getElementById("form-barang-kode").value.trim();
    const nama = document.getElementById("form-barang-nama").value.trim();
    const kategori_id = Number(document.getElementById("form-barang-kategori").value);
    const merek = document.getElementById("form-barang-merek").value.trim();
    const jenis = document.getElementById("form-barang-jenis").value;
    const satuan = document.getElementById("form-barang-satuan").value.trim().toUpperCase();
    const hargaRaw = document.getElementById("form-barang-harga").value;
    const harga_jual = hargaRaw === "" ? 0 : Number(hargaRaw);
    const barcode = document.getElementById("form-barang-barcode").value.trim();
    const stokRaw = document.getElementById("form-barang-stok").value;
    const stok = stokRaw === "" ? 0 : Number(stokRaw);
    const stokMinRaw = document.getElementById("form-barang-stok-min").value;
    const stok_min = stokMinRaw === "" ? 5 : Number(stokMinRaw);
    const lokasi = document.getElementById("form-barang-lokasi").value.trim();
    const deskripsi = document.getElementById("form-barang-deskripsi").value.trim();
    let foto = document.getElementById("form-barang-foto-base64").value;

    if (!kode || !nama || !kategori_id || !satuan) {
      UI.showToast("Peringatan", "Kode, Nama, Kategori, dan Satuan wajib diisi!", "warning");
      return;
    }
    if (!Number.isFinite(harga_jual) || harga_jual < 0) {
      UI.showToast("Peringatan", "Harga jual tidak boleh negatif!", "warning");
      return;
    }
    if (!Number.isFinite(stok) || stok < 0 || !Number.isFinite(stok_min) || stok_min < 0) {
      UI.showToast("Peringatan", "Stok awal dan batas minimum tidak boleh negatif!", "warning");
      return;
    }

    const submitBtn = document.querySelector("#form-barang button[type='submit']");
    this.isSubmitting = true;
    UI.setButtonLoading(submitBtn, true, "Menyimpan...");

    try {
      if (this.pendingFotoFile) {
        foto = await db.uploadBarangImage(this.pendingFotoFile, kode);
      }

      const currentUser = Auth.getCurrentUser();
      if (id) {
        await db.update("barang", id, {
          kode, nama, kategori_id, merek: merek || null, jenis, satuan,
          harga_jual, barcode: barcode || null,
          stok_minimum: stok_min, lokasi, deskripsi, foto
        });

        try {
          await db.logActivity(
            currentUser.id,
            currentUser.nama,
            "UPDATE_BARANG",
            `Mengubah informasi master barang ${kode} - ${nama}`
          );
        } catch (logErr) {
          console.warn("Log update barang gagal:", logErr.message);
        }

        UI.showToast("Berhasil Disimpan", `Data barang ${nama} berhasil diperbarui.`, "success");
      } else {
        await db.createBarang({
          kode, nama, kategori_id, merek: merek || null, jenis, satuan,
          harga_jual, barcode: barcode || null,
          stok, stok_minimum: stok_min, lokasi, deskripsi, foto
        });

        UI.showToast("Berhasil Ditambahkan", `Barang baru ${nama} berhasil disimpan ke sistem.`, "success");
      }

      this.pendingFotoFile = null;
      UI.closeModal("form-barang-modal");
      this.render();
      if (typeof Dashboard !== "undefined") Dashboard.renderMetrics();
    } catch (err) {
      UI.showToast("Gagal Menyimpan Barang", err.message, "danger");
    } finally {
      this.isSubmitting = false;
      UI.setButtonLoading(submitBtn, false);
    }
  },

  deleteItem(id) {
    if (!Auth.isAdmin()) {
      UI.showToast("Akses Ditolak", "Hanya Administrator yang memiliki wewenang menonaktifkan barang.", "danger");
      return;
    }

    const barang = db.getById("barang", id);
    if (!barang) return;

    UI.showConfirmModal({
      title: "Nonaktifkan Barang Master",
      messageHtml: `Apakah Anda yakin ingin menonaktifkan <strong>${UI.escapeHtml(barang.kode)} - ${UI.escapeHtml(barang.nama)}</strong>?<br><br><span class="text-muted">Histori transaksi tetap tersimpan secara aman (soft delete).</span>`,
      confirmText: "Ya, Nonaktifkan",
      type: "danger",
      onConfirm: async () => {
        const currentUser = Auth.getCurrentUser();
        try {
          await db.softDeleteBarang(id);
          try {
            await db.logActivity(
              currentUser.id,
              currentUser.nama,
              "HAPUS_BARANG",
              `Menonaktifkan barang ${barang.kode} - ${barang.nama}`
            );
          } catch (logErr) {
            console.warn("Log hapus barang gagal:", logErr.message);
          }
          UI.showToast("Barang Dinonaktifkan", `Barang ${barang.nama} berhasil dinonaktifkan.`, "info");
          this.render();
          if (typeof Dashboard !== "undefined") Dashboard.renderMetrics();
        } catch (err) {
          UI.showToast("Gagal Menonaktifkan", err.message, "danger");
        }
      }
    });
  },

  openPenawaranModal(id) {
    const barang = db.getById("barang", id);
    if (!barang) return;

    document.getElementById("penawaran-item-title").innerText = barang.nama;
    document.getElementById("penawaran-item-sku").innerText = `Kode/SKU: ${barang.kode} • Satuan: ${barang.satuan} • Kategori: ${barang.kategori_nama || "-"}`;
    document.getElementById("form-penawaran").dataset.barangId = barang.id;
    UI.openModal("penawaran-modal");
  },

  async submitPenawaran(e) {
    e.preventDefault();
    const form = document.getElementById("form-penawaran");
    const submitBtn = form.querySelector("button[type='submit']");
    const barangId = form.dataset.barangId;
    const barang = db.getById("barang", barangId);
    const nama = document.getElementById("penawaran-nama").value.trim();
    const qty = document.getElementById("penawaran-qty").value;
    const phone = document.getElementById("penawaran-phone").value.trim();
    const currentUser = Auth.getCurrentUser();

    UI.setButtonLoading(submitBtn, true, "Mengirim...");
    try {
      await db.logActivity(
        currentUser ? currentUser.id : null,
        nama || "Pemohon",
        "MINTA_PENAWARAN",
        `Permintaan penawaran ${barang ? barang.kode : "-"}: ${qty} unit dari ${nama} (${phone})`
      );
      UI.closeModal("penawaran-modal");
      UI.showToast("Permintaan Terkirim", `Permintaan penawaran untuk ${barang ? barang.nama : "item"} berhasil dicatat.`, "success");
      form.reset();
    } catch (err) {
      UI.showToast("Permintaan Tidak Tercatat", err.message, "danger");
    } finally {
      UI.setButtonLoading(submitBtn, false);
    }
  },

  showDetail(id) {
    const barang = db.getById("barang", id);
    if (!barang) return;

    const kategori = db.getById("kategori", barang.kategori_id) || { nama: barang.kategori_nama || "-" };
    const tracking = db.getPelacakanTujuan(barang.id);
    const masukList = db.getAll("barang_masuk").filter(m => Number(m.barang_id) === Number(barang.id));

    let statusText = "Aman";
    let statusBadgeClass = "badge-success";
    if (barang.stok <= 0) {
      statusText = "Habis";
      statusBadgeClass = "badge-danger";
    } else if (barang.stok <= barang.stok_minimum) {
      statusText = "Menipis";
      statusBadgeClass = "badge-warning";
    }

    const modalContent = document.getElementById("detail-barang-content");
    if (!modalContent) return;

    const hargaTampil = (barang.harga_jual && Number(barang.harga_jual) > 0)
      ? `<span class="text-success font-bold font-mono">${UI.formatRupiah(barang.harga_jual)}</span>`
      : `<span class="badge" style="background: #e0f2fe; color: #0284c7; font-weight: 600; padding: 4px 8px;">Minta Penawaran / Hubungi Kami</span>`;

    const safeSatuan = UI.escapeHtml(barang.satuan);
    const safeNama = UI.escapeHtml(barang.nama);
    const safeKode = UI.escapeHtml(barang.kode);

    modalContent.innerHTML = `
      <div class="detail-header-card">
        <div class="d-flex align-items-center justify-content-between flex-wrap gap-3">
          <div>
            <div class="d-flex align-items-center gap-2 mb-1 flex-wrap">
              <span class="badge-code font-bold font-mono">${safeKode}</span>
              <span class="badge ${statusBadgeClass}"><span class="badge-dot"></span> ${statusText}</span>
              <span class="badge-category">${UI.escapeHtml(kategori.nama)}</span>
              ${barang.merek && barang.merek !== "-" ? `<span class="badge" style="background: #e0f2fe; color: #0369a1; font-weight: 600;">Merek: ${UI.escapeHtml(barang.merek)}</span>` : ""}
              ${barang.jenis && barang.jenis !== "INV" ? `<span class="badge badge-warning">Tipe: ${UI.escapeHtml(barang.jenis)}</span>` : ""}
            </div>
            <h2 class="detail-title">${safeNama}</h2>
          </div>
          <div class="detail-stock-box">
            <div class="text-muted small">Sisa Stok Fisik</div>
            <div class="detail-stock-number">${Number(barang.stok).toLocaleString("id-ID")} <span class="small font-normal">${safeSatuan}</span></div>
          </div>
        </div>
      </div>

      <div class="detail-grid-info">
        <div class="info-card">
          <div class="info-label">Lokasi Gudang / Rak</div>
          <div class="info-value font-semibold text-primary">📍 ${UI.escapeHtml(barang.lokasi || "Gudang Utama - Suku Cadang")}</div>
        </div>
        <div class="info-card">
          <div class="info-label">Batas Minimum Stok</div>
          <div class="info-value font-semibold">${Number(barang.stok_minimum ?? 5)} ${safeSatuan}</div>
        </div>
        <div class="info-card">
          <div class="info-label">Harga Jual Satuan</div>
          <div class="info-value font-semibold">${hargaTampil}</div>
        </div>
        <div class="info-card">
          <div class="info-label">Satuan & Konversi</div>
          <div class="info-value font-semibold font-mono">
            ${safeSatuan}
            ${barang.satuan_2 && barang.rasio_satuan_2 ? `<br><small class="text-muted">(1 ${UI.escapeHtml(barang.satuan_2)} = ${Number(barang.rasio_satuan_2)} ${safeSatuan})</small>` : ""}
          </div>
        </div>
      </div>

      ${barang.barcode ? `
        <div class="mt-2 p-2 bg-subtle d-flex align-items-center gap-2" style="background: #f8fafc; border-radius: 6px; border: 1px solid var(--border-color);">
          <span class="small font-bold text-muted">UPC / Barcode:</span>
          <span class="font-mono font-bold">${UI.escapeHtml(barang.barcode)}</span>
        </div>
      ` : ""}

      <div class="detail-description-section mt-3">
        <h4 class="section-subheading">Deskripsi & Spesifikasi Produk</h4>
        <div class="description-box">
          ${UI.escapeHtml(barang.deskripsi || "Suku cadang industri resmi original dengan jaminan kualitas standar pabrik.")}
        </div>
      </div>

      <div class="mt-3 p-3 text-center" style="background: #f0fdf4; border: 1px dashed #22c55e; border-radius: 8px;">
        <span class="font-medium text-dark">Tertarik memesan item ini untuk kebutuhan proyek atau industri Anda?</span>
        <button type="button" class="btn btn-sm btn-primary ml-2" onclick="UI.closeModal('detail-barang-modal'); BarangModule.openPenawaranModal(${Number(barang.id)})">
          📄 Minta Surat Penawaran Resmi
        </button>
      </div>

      <div class="detail-tracking-section mt-4">
        <div class="d-flex align-items-center justify-content-between mb-2">
          <h4 class="section-subheading text-dark">🚀 Pelacakan Distribusi Tujuan Barang Keluar</h4>
          <span class="badge badge-primary font-bold">Total Keluar: ${tracking.totalSemuaKeluar} ${safeSatuan}</span>
        </div>

        ${tracking.destinasiList.length === 0 ? `
          <div class="empty-tracking-box">
            <p class="text-muted mb-0">Barang ini belum pernah didistribusikan / dikeluarkan ke cabang atau proyek manapun.</p>
          </div>
        ` : `
          <div class="destination-summary-grid">
            ${tracking.destinasiList.map(dest => `
              <div class="destination-card">
                <div class="destination-header">
                  <div class="destination-name">🏢 ${UI.escapeHtml(dest.tujuan)}</div>
                  <span class="destination-qty">${Number(dest.total_keluar)} ${safeSatuan}</span>
                </div>
                <div class="destination-address"><small>📍 ${UI.escapeHtml(dest.alamat)}</small></div>
                <div class="destination-last"><small>Terakhir dikirim: ${UI.formatTanggal(dest.transaksi_terakhir)}</small></div>
              </div>
            `).join("")}
          </div>

          <h5 class="mt-4 mb-2 font-semibold">Rincian Seluruh Transaksi Pengeluaran Barang Ini:</h5>
          <div class="table-responsive">
            <table class="data-table data-table-sm">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>No. Surat Jalan</th>
                  <th>Jumlah</th>
                  <th>Tujuan</th>
                  <th>Penerima</th>
                  <th>Keterangan</th>
                </tr>
              </thead>
              <tbody>
                ${tracking.riwayatLengkap.map(trx => `
                  <tr>
                    <td>${UI.formatTanggal(trx.tanggal)}</td>
                    <td><span class="badge-doc">${UI.escapeHtml(trx.no_surat_jalan)}</span></td>
                    <td class="font-bold text-danger">-${Number(trx.jumlah)} ${safeSatuan}</td>
                    <td class="font-medium">${UI.escapeHtml(trx.tujuan)}</td>
                    <td>${UI.escapeHtml(trx.penerima)}</td>
                    <td><small class="text-muted">${UI.escapeHtml(trx.keterangan || "-")}</small></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <div class="detail-inbound-section mt-4">
        <h4 class="section-subheading text-dark">📥 Riwayat Pengadaan / Barang Masuk</h4>
        ${masukList.length === 0 ? `
          <p class="text-muted small">Belum ada riwayat penerimaan barang masuk.</p>
        ` : `
          <div class="table-responsive">
            <table class="data-table data-table-sm">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>No. PO / Dokumen</th>
                  <th>Jumlah</th>
                  <th>Supplier</th>
                  <th>Keterangan</th>
                </tr>
              </thead>
              <tbody>
                ${masukList.map(trx => `
                  <tr>
                    <td>${UI.formatTanggal(trx.tanggal)}</td>
                    <td><span class="badge-doc">${UI.escapeHtml(trx.no_dokumen)}</span></td>
                    <td class="font-bold text-success">+${Number(trx.jumlah)} ${safeSatuan}</td>
                    <td class="font-medium">${UI.escapeHtml(trx.supplier)}</td>
                    <td><small class="text-muted">${UI.escapeHtml(trx.keterangan || "-")}</small></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    UI.openModal("detail-barang-modal");
  }
};
