/**
 * ============================================================================
 * LAPISAN PENYIMPANAN DATA & DATABASE SUPABASE (TERAUTENTIKASI & REAL-TIME)
 * PT. TEKNOLOGI HANDAL NUSANTARA / EVENTORI INVENTORY
 * ============================================================================
 */

class StorageManager {
  constructor() {
    this.client = null;
    this.isConfigured = false;
    this.isInitialized = false;
    this.channel = null;
    this.signedImageUrlCache = new Map();

    this.cache = {
      barang: [],
      kategori: [],
      barang_masuk: [],
      barang_keluar: [],
      surat_jalan: [],
      stok_opname: [],
      retur_barang: [],
      mutasi_lokasi: [],
      users: [],
      log_aktivitas: []
    };

    this.indexByKode = new Map();
    this.indexByKategori = new Map();
    this.indexByMerek = new Map();

    this.checkConfiguration();
  }

  checkConfiguration() {
    const isConfiguredValue = value =>
      Boolean(value) && !value.includes("[TEMPEL_") && !value.includes("YOUR_");
    if (
      typeof SUPABASE_CONFIG !== "undefined" &&
      isConfiguredValue(SUPABASE_CONFIG.URL) &&
      isConfiguredValue(SUPABASE_CONFIG.ANON_KEY)
    ) {
      this.isConfigured = true;
      if (typeof window !== "undefined" && window.supabase && window.supabase.createClient) {
        this.client = window.supabase.createClient(SUPABASE_CONFIG.URL, SUPABASE_CONFIG.ANON_KEY);
      }
    } else {
      this.isConfigured = false;
    }
    return this.isConfigured;
  }

  resetLocalState() {
    Object.keys(this.cache).forEach(k => {
      this.cache[k] = [];
    });
    this.indexByKode.clear();
    this.indexByKategori.clear();
    this.indexByMerek.clear();
    this.signedImageUrlCache.clear();
    this.isInitialized = false;
    if (this.channel && this.client) {
      this.client.removeChannel(this.channel);
      this.channel = null;
    }
  }

  async init() {
    this.checkConfiguration();

    if (!this.isConfigured || !this.client) {
      const error = new Error("Supabase belum dikonfigurasi. Isi SUPABASE_URL dan SUPABASE_ANON_KEY di .env.");
      this.updateConnectionUI(false, error.message);
      throw error;
    }

    if (typeof Auth !== "undefined") {
      Auth.listenAuthChanges();
      const user = await Auth.restoreSession();
      if (user) {
        await this.loadAuthorizedData();
      } else {
        this.updateConnectionUI(true, "Menunggu Login");
      }
    }

    return true;
  }

  async loadAuthorizedData() {
    try {
      await this.fetchAllRemote();
      this.setupRealtimeSubscription();
      this.updateConnectionUI(true);
      this.isInitialized = true;
    } catch (err) {
      console.error("Gagal memuat data dari Supabase Cloud:", err);
      this.updateConnectionUI(false, err.message);
      throw err;
    }
  }

  updateConnectionUI(isConnected, statusNote = "") {
    const statusDot = document.querySelector(".pulse-dot");
    const statusText = document.querySelector(".system-status-indicator span:last-child");

    if (statusText) {
      if (isConnected) {
        statusText.textContent = statusNote
          ? `🟢 Supabase (${statusNote})`
          : `🟢 Supabase Online (Real-time)`;
        statusText.title = "Terhubung ke Supabase Cloud";
        if (statusDot) statusDot.style.background = "#10b981";
      } else {
        statusText.textContent = `🟡 Supabase Offline (${statusNote || "Cek konfigurasi"})`;
        statusText.title = "Periksa SUPABASE_URL & SUPABASE_ANON_KEY di .env";
        if (statusDot) statusDot.style.background = "#f59e0b";
      }
    }
  }

  setupRealtimeSubscription() {
    if (!this.client || this.channel) return;

    const watchedTables = [
      "kategori", "barang", "barang_masuk", "barang_keluar",
      "surat_jalan", "stok_opname", "retur_barang", "mutasi_lokasi"
    ];

    try {
      let ch = this.client.channel("supabase_inventory_realtime");
      watchedTables.forEach(tbl => {
        ch = ch.on("postgres_changes", { event: "*", schema: "public", table: tbl }, payload => {
          this.handleRealtimeChange(payload);
        });
      });
      this.channel = ch.subscribe(status => {
        if (status === "SUBSCRIBED") {
          console.log("🟢 Realtime Subscription Supabase Aktif!");
        }
      });
    } catch (e) {
      console.warn("Gagal mengaktifkan Realtime Subscription:", e);
    }
  }

  isUserEditingActiveForm() {
    const active = typeof document !== "undefined" ? document.activeElement : null;
    if (!active) return false;
    const tag = active.tagName;
    if (tag !== "INPUT" && tag !== "SELECT" && tag !== "TEXTAREA") return false;
    return Boolean(active.closest("form"));
  }

  handleRealtimeChange(payload) {
    const { table, eventType, new: newRecord, old: oldRecord } = payload;
    if (!this.cache[table]) this.cache[table] = [];

    if (eventType === "INSERT") {
      const exists = this.cache[table].some(item => Number(item.id) === Number(newRecord.id));
      if (!exists) {
        this.cache[table].unshift(this.normalizeRecord(table, newRecord));
      }
    } else if (eventType === "UPDATE") {
      const idx = this.cache[table].findIndex(item => Number(item.id) === Number(newRecord.id));
      if (idx !== -1) {
        this.cache[table][idx] = this.normalizeRecord(table, newRecord);
      } else {
        this.cache[table].unshift(this.normalizeRecord(table, newRecord));
      }
    } else if (eventType === "DELETE") {
      this.cache[table] = this.cache[table].filter(item => Number(item.id) !== Number(oldRecord.id));
    }

    if (table === "barang") {
      this.buildIndexes();
    }

    // Hindari me-reset dropdown/input ketika user sedang mengisi form transaksi
    if (!this.isUserEditingActiveForm() && typeof Navigation !== "undefined" && Navigation.currentTab) {
      Navigation.renderCurrentTab(Navigation.currentTab);
    }

    if (typeof UI !== "undefined" && UI.showToast) {
      UI.showToast("Pembaruan Data", `Data ${table} diperbarui secara real-time.`, "info", 2000);
    }
  }

  normalizeRecord(table, item) {
    if (!item) return item;
    const norm = { ...item };

    if (table === "barang") {
      norm.nama = norm.nama_barang || norm.nama;
      norm.nama_barang = norm.nama_barang || norm.nama;
      norm.stok = Number(norm.stok_saat_ini !== undefined ? norm.stok_saat_ini : norm.stok) || 0;
      norm.stok_saat_ini = norm.stok;
      norm.stok_minimum = norm.stok_minimum !== undefined && norm.stok_minimum !== null
        ? Number(norm.stok_minimum)
        : 5;
      norm.kategori_nama = norm.kategori_nama || norm.kategori || "Lain-lain";
      norm.merek = norm.merek || "-";
      norm.jenis = norm.jenis || "INV";
      norm.is_active = norm.is_active !== false;
      norm.harga_jual = Number(norm.harga_jual) || 0;
      if (norm.harga_beli !== undefined) norm.harga_beli = Number(norm.harga_beli) || 0;
    } else if (table === "kategori") {
      norm.nama = norm.nama_kategori || norm.nama;
      norm.nama_kategori = norm.nama_kategori || norm.nama;
    } else if (table === "users") {
      norm.nama = norm.nama_lengkap || norm.nama;
      norm.nama_lengkap = norm.nama_lengkap || norm.nama;
      norm.is_active = norm.is_active !== false;
    } else if (table === "barang_masuk") {
      norm.no_dokumen = norm.no_po || norm.no_dokumen || "-";
      norm.no_po = norm.no_dokumen;
    } else if (table === "barang_keluar") {
      norm.penerima = norm.pic || norm.penerima || "-";
      norm.pic = norm.penerima;
    } else if (table === "log_aktivitas") {
      norm.rincian = norm.detail || norm.rincian || "-";
      norm.detail = norm.rincian;
    }
    return norm;
  }

  async fetchAllRemote() {
    if (!this.client) return false;

    const baseTables = [
      ["kategori", { maxRows: 5000 }],
      ["barang", { maxRows: 10000 }],
      ["barang_masuk", { maxRows: 2000 }],
      ["barang_keluar", { maxRows: 2000 }],
      ["surat_jalan", { maxRows: 2000 }],
      ["stok_opname", { maxRows: 1000 }],
      ["retur_barang", { maxRows: 1000 }],
      ["mutasi_lokasi", { maxRows: 1000 }]
    ];

    await Promise.all(baseTables.map(([table, opts]) => this.fetchTable(table, opts)));

    if (typeof Auth !== "undefined" && Auth.isAdmin()) {
      await Promise.all([
        this.fetchTable("users", { maxRows: 1000 }),
        this.fetchTable("log_aktivitas", { maxRows: 1000 }),
        this.fetchHargaModal()
      ]);
    } else {
      this.cache.users = [];
      this.cache.log_aktivitas = [];
    }

    this.buildIndexes();
    return true;
  }

  async fetchHargaModal() {
    if (!this.client) return;
    const { data, error } = await this.client.from("barang_harga_modal").select("barang_id, harga_beli");
    if (error) return;
    const modalMap = new Map(data.map(r => [Number(r.barang_id), Number(r.harga_beli) || 0]));
    this.cache.barang.forEach(item => {
      if (modalMap.has(Number(item.id))) {
        item.harga_beli = modalMap.get(Number(item.id));
      }
    });
  }

  async fetchTable(table, { maxRows = 5000 } = {}) {
    if (!this.client) throw new Error("Koneksi Supabase belum tersedia.");

    const rows = [];
    const pageSize = 1000;
    const ascending = table === "barang" || table === "kategori" || table === "users";
    for (let offset = 0; offset < maxRows; offset += pageSize) {
      const limit = Math.min(pageSize, maxRows - offset);
      const { data, error } = await this.client
        .from(table)
        .select("*")
        .order("id", { ascending })
        .range(offset, offset + limit - 1);
      if (error) {
        throw new Error(`Gagal memuat tabel ${table}: ${error.message}`);
      }
      rows.push(...data);
      if (data.length < limit) break;
    }

    this.cache[table] = rows.map(item => this.normalizeRecord(table, item));
    if (table === "barang") this.buildIndexes();
    return this.cache[table];
  }

  buildIndexes() {
    this.indexByKode.clear();
    this.indexByKategori.clear();
    this.indexByMerek.clear();

    const barangList = this.cache.barang || [];
    barangList.forEach(b => {
      if (b.kode) {
        this.indexByKode.set(String(b.kode).toLowerCase(), b);
      }
      const katId = Number(b.kategori_id);
      if (!this.indexByKategori.has(katId)) this.indexByKategori.set(katId, []);
      this.indexByKategori.get(katId).push(b);

      const merek = (b.merek || "Tanpa Merek").trim();
      if (!this.indexByMerek.has(merek)) this.indexByMerek.set(merek, []);
      this.indexByMerek.get(merek).push(b);
    });
  }

  getAll(table) {
    return this.cache[table] || [];
  }

  getActiveBarang({ onlyInventory = false } = {}) {
    return this.getAll("barang").filter(b => {
      if (b.is_active === false) return false;
      if (onlyInventory && b.jenis && b.jenis !== "INV") return false;
      return true;
    });
  }

  getById(table, id) {
    const items = this.getAll(table);
    return items.find(item => Number(item.id) === Number(id)) || null;
  }

  getByKode(kode) {
    if (!kode) return null;
    return this.indexByKode.get(String(kode).toLowerCase()) || null;
  }

  getByBarcode(barcode) {
    if (!barcode) return null;
    const q = String(barcode).trim().toLowerCase();
    return this.getAll("barang").find(b =>
      b.is_active !== false && b.barcode && String(b.barcode).toLowerCase() === q
    ) || null;
  }

  getAllBrands() {
    const barangList = this.getActiveBarang();
    const brands = new Set();
    barangList.forEach(b => {
      if (b.merek && b.merek.trim() && b.merek !== "-") {
        brands.add(b.merek.trim());
      }
    });
    return Array.from(brands).sort((a, b) => a.localeCompare(b));
  }

  assertWritePermission(table, action = "write") {
    const user = typeof Auth !== "undefined" ? Auth.getCurrentUser() : null;
    if (!user) throw new Error("Silakan masuk sebelum mengubah data.");
    if (table === "log_aktivitas" && action === "insert") return;
    if (!Auth.isAdmin()) {
      throw new Error("Akses hanya baca. Hanya Admin atau Administrator yang dapat mengubah data.");
    }
  }

  async uploadBarangImage(file, kode) {
    if (!this.client) throw new Error("Koneksi Supabase belum tersedia.");
    if (!file) return "";

    const allowedTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const maxBytes = 2 * 1024 * 1024; // 2 MB
    if (!allowedTypes.includes(file.type)) {
      throw new Error("Format gambar harus JPG, PNG, WEBP, atau GIF.");
    }
    if (file.size > maxBytes) {
      throw new Error("Ukuran gambar maksimal 2 MB.");
    }

    const ext = file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const safeKode = String(kode || "item").replace(/[^a-zA-Z0-9_-]/g, "_");
    const objectPath = `${safeKode}_${Date.now()}.${ext}`;

    const { error } = await this.client.storage
      .from("barang-images")
      .upload(objectPath, file, { contentType: file.type, upsert: true });

    if (error) {
      throw new Error(`Gagal mengunggah foto ke Supabase Storage: ${error.message}`);
    }

    const { data: signedData } = await this.client.storage
      .from("barang-images")
      .createSignedUrl(objectPath, 3600);
    if (signedData?.signedUrl) {
      this.signedImageUrlCache.set(`storage:${objectPath}`, signedData.signedUrl);
    }

    return `storage:${objectPath}`;
  }

  resolveImageUrl(fotoValue) {
    if (!fotoValue) return "";
    if (fotoValue.startsWith("storage:")) {
      return this.signedImageUrlCache.get(fotoValue) || "";
    }
    return typeof UI !== "undefined" ? UI.sanitizeImageSrc(fotoValue) : fotoValue;
  }

  async preloadSignedImageUrl(fotoValue) {
    if (!this.client || !fotoValue || !fotoValue.startsWith("storage:")) return "";
    if (this.signedImageUrlCache.has(fotoValue)) {
      return this.signedImageUrlCache.get(fotoValue);
    }
    const objectPath = fotoValue.slice("storage:".length);
    const { data, error } = await this.client.storage
      .from("barang-images")
      .createSignedUrl(objectPath, 3600);
    if (!error && data?.signedUrl) {
      this.signedImageUrlCache.set(fotoValue, data.signedUrl);
      return data.signedUrl;
    }
    return "";
  }

  async insert(table, data) {
    if (table !== "log_aktivitas") this.assertWritePermission(table, "insert");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    const payload = { ...data };

    if (table === "kategori") {
      payload.nama_kategori = payload.nama_kategori || payload.nama;
      payload.nama = payload.nama_kategori;
    } else if (table === "users") {
      payload.nama_lengkap = payload.nama_lengkap || payload.nama;
      payload.nama = payload.nama_lengkap;
    } else if (table === "log_aktivitas") {
      payload.detail = payload.detail || payload.rincian || "-";
      payload.rincian = payload.detail;
      payload.waktu = payload.waktu || new Date().toISOString();
    }

    const { data: inserted, error } = await this.client
      .from(table)
      .insert([payload])
      .select()
      .single();

    if (error) throw new Error(error.message);

    const normalized = this.normalizeRecord(table, inserted);
    this.cache[table].unshift(normalized);
    return normalized;
  }

  async update(table, id, data) {
    this.assertWritePermission(table, "update");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    const payload = { ...data };

    if (table === "barang") {
      if (payload.nama) payload.nama_barang = payload.nama;
      delete payload.stok;
      delete payload.stok_saat_ini;
      delete payload.harga_beli;
      payload.updated_at = new Date().toISOString();
    } else if (table === "kategori") {
      if (payload.nama) payload.nama_kategori = payload.nama;
    } else if (table === "users") {
      if (payload.nama) payload.nama_lengkap = payload.nama;
      delete payload.password;
    }

    const { data: updated, error } = await this.client
      .from(table)
      .update(payload)
      .eq("id", Number(id))
      .select()
      .single();

    if (error) throw new Error(error.message);

    const normalized = this.normalizeRecord(table, updated);
    const idx = this.cache[table].findIndex(item => Number(item.id) === Number(id));
    if (idx !== -1) this.cache[table][idx] = normalized;
    if (table === "barang") this.buildIndexes();
    return normalized;
  }

  async createBarang(payload) {
    this.assertWritePermission("barang", "insert");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");

    const { data, error } = await this.client.rpc("create_barang_with_opening_stock", {
      p_kode: payload.kode,
      p_nama: payload.nama,
      p_kategori_id: Number(payload.kategori_id),
      p_merek: payload.merek || null,
      p_jenis: payload.jenis || "INV",
      p_satuan: payload.satuan,
      p_satuan_2: payload.satuan_2 || null,
      p_rasio_satuan_2: payload.rasio_satuan_2 ? Number(payload.rasio_satuan_2) : null,
      p_harga_jual: Number(payload.harga_jual) || 0,
      p_barcode: payload.barcode || null,
      p_stok_awal: Number(payload.stok) || 0,
      p_stok_minimum: payload.stok_minimum !== undefined ? Number(payload.stok_minimum) : 5,
      p_lokasi: payload.lokasi || "Gudang Utama - Suku Cadang",
      p_deskripsi: payload.deskripsi || null,
      p_foto: payload.foto || ""
    });

    if (error) throw new Error(error.message);

    if (Auth.isAdmin() && payload.harga_beli !== undefined) {
      await this.client
        .from("barang_harga_modal")
        .upsert({ barang_id: data.id, harga_beli: Number(payload.harga_beli) || 0 }, { onConflict: "barang_id" });
    }

    await this.fetchAllRemote();
    return this.getById("barang", data.id);
  }

  async softDeleteBarang(id) {
    this.assertWritePermission("barang", "delete");
    return this.update("barang", id, { is_active: false });
  }

  async logActivity(userId, namaUser, aksi, rincian) {
    const currentUser = typeof Auth !== "undefined" ? Auth.getCurrentUser() : null;
    if (!currentUser) return null;

    return this.insert("log_aktivitas", {
      user_id: currentUser.id,
      username: currentUser.username,
      nama_user: currentUser.nama || namaUser,
      aksi,
      detail: rincian,
      rincian,
      waktu: new Date().toISOString()
    });
  }

  getBarangWithDetails({ includeInactive = false } = {}) {
    const barangList = includeInactive ? this.getAll("barang") : this.getActiveBarang();
    const kategoriList = this.getAll("kategori");
    const kategoriMap = {};
    kategoriList.forEach(k => { kategoriMap[k.id] = k.nama || k.nama_kategori; });

    const isAdmin = typeof Auth !== "undefined" && Auth.isAdmin();

    return barangList.map(b => {
      let status = "Aman";
      let statusClass = "status-aman";
      const stok = Number(b.stok !== undefined ? b.stok : b.stok_saat_ini) || 0;
      const stokMin = b.stok_minimum !== undefined && b.stok_minimum !== null ? Number(b.stok_minimum) : 5;

      if (stok <= 0) {
        status = "Habis";
        statusClass = "status-habis";
      } else if (stok <= stokMin) {
        status = "Menipis";
        statusClass = "status-menipis";
      }

      const safeItem = { ...b };
      if (!isAdmin && safeItem.harga_beli !== undefined) {
        delete safeItem.harga_beli;
      }

      return {
        ...safeItem,
        stok,
        stok_saat_ini: stok,
        stok_minimum: stokMin,
        kategori_nama: kategoriMap[b.kategori_id] || b.kategori_nama || b.kategori || "Lain-lain",
        merek: b.merek || "-",
        jenis: b.jenis || "INV",
        harga_jual: Number(b.harga_jual) || 0,
        status,
        statusClass
      };
    });
  }

  updateCacheAfterStockMovement(table, barangId, result) {
    const stock = Number(result.new_stock);
    const barangIndex = this.cache.barang.findIndex(item => Number(item.id) === Number(barangId));
    if (barangIndex !== -1) {
      this.cache.barang[barangIndex] = this.normalizeRecord("barang", {
        ...this.cache.barang[barangIndex],
        stok: stock,
        stok_saat_ini: stock,
        updated_at: new Date().toISOString()
      });
    }

    if (result.record) {
      const movement = this.normalizeRecord(table, result.record);
      if (!this.cache[table].some(item => Number(item.id) === Number(movement.id))) {
        this.cache[table].unshift(movement);
      }
    }
    if (result.activity && Auth.isAdmin()) {
      const activity = this.normalizeRecord("log_aktivitas", result.activity);
      if (!this.cache.log_aktivitas.some(item => Number(item.id) === Number(activity.id))) {
        this.cache.log_aktivitas.unshift(activity);
      }
    }
    this.buildIndexes();
  }

  async generateDocumentNumber(type) {
    if (!this.client) return "";
    const { data, error } = await this.client.rpc("generate_document_number", { p_type: type });
    if (error) throw new Error(error.message);
    return data;
  }

  async tambahBarangMasuk(data) {
    this.assertWritePermission("barang_masuk");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    const qty = Number(data.jumlah);
    if (!Number.isFinite(qty) || qty <= 0) throw new Error("Jumlah barang masuk harus lebih besar dari 0!");

    const fallbackDate = typeof UI !== "undefined" ? UI.getLocalDateISO() : new Date().toISOString().slice(0, 10);
    const { data: result, error } = await this.client.rpc("record_stock_movement", {
      p_is_inbound: true,
      p_barang_id: Number(data.barang_id),
      p_tanggal: data.tanggal || fallbackDate,
      p_jumlah: qty,
      p_tujuan: null,
      p_alamat_tujuan: null,
      p_pic: null,
      p_supplier: data.supplier || "-",
      p_no_dokumen: data.no_dokumen || data.no_po || "-",
      p_keterangan: data.keterangan || "-",
      p_no_surat_jalan: null
    });
    if (error) throw new Error(error.message);

    this.updateCacheAfterStockMovement("barang_masuk", data.barang_id, result);
    return { record: this.normalizeRecord("barang_masuk", result.record), newStock: Number(result.new_stock) };
  }

  async tambahBarangKeluarMulti(header, items) {
    this.assertWritePermission("barang_keluar");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error("Minimal harus ada 1 barang untuk dikeluarkan.");
    }

    const fallbackDate = typeof UI !== "undefined" ? UI.getLocalDateISO() : new Date().toISOString().slice(0, 10);
    const { data: result, error } = await this.client.rpc("record_multi_outbound", {
      p_tanggal: header.tanggal || fallbackDate,
      p_tujuan: header.tujuan,
      p_alamat_tujuan: header.alamat_tujuan || "-",
      p_pic: header.penerima,
      p_keterangan: header.keterangan || "-",
      p_no_surat_jalan: header.no_surat_jalan || null,
      p_items: items.map(it => ({ barang_id: Number(it.barang_id), jumlah: Number(it.jumlah) }))
    });
    if (error) throw new Error(error.message);

    if (result?.surat_jalan) {
      this.cache.surat_jalan.unshift(result.surat_jalan);
    }
    (result?.items || []).forEach(entry => {
      this.updateCacheAfterStockMovement("barang_keluar", entry.record.barang_id, entry);
    });
    return result;
  }

  async catatStokOpname({ barang_id, stok_fisik, tanggal, catatan }) {
    this.assertWritePermission("stok_opname");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    const { data: result, error } = await this.client.rpc("record_stock_opname", {
      p_barang_id: Number(barang_id),
      p_stok_fisik: Number(stok_fisik),
      p_tanggal: tanggal || UI.getLocalDateISO(),
      p_catatan: catatan || "-"
    });
    if (error) throw new Error(error.message);
    this.updateCacheAfterStockMovement("stok_opname", barang_id, result);
    return result;
  }

  async catatReturBarang({ jenis_retur, barang_id, jumlah, tanggal, no_referensi, pihak, alasan }) {
    this.assertWritePermission("retur_barang");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    const { data: result, error } = await this.client.rpc("record_stock_return", {
      p_jenis_retur: jenis_retur,
      p_barang_id: Number(barang_id),
      p_jumlah: Number(jumlah),
      p_tanggal: tanggal || UI.getLocalDateISO(),
      p_no_referensi: no_referensi || "-",
      p_pihak: pihak,
      p_alasan: alasan || "-"
    });
    if (error) throw new Error(error.message);
    this.updateCacheAfterStockMovement("retur_barang", barang_id, result);
    return result;
  }

  async catatMutasiLokasi({ barang_id, lokasi_tujuan, tanggal, catatan }) {
    this.assertWritePermission("mutasi_lokasi");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    const { data: result, error } = await this.client.rpc("record_location_transfer", {
      p_barang_id: Number(barang_id),
      p_lokasi_tujuan: lokasi_tujuan,
      p_tanggal: tanggal || UI.getLocalDateISO(),
      p_catatan: catatan || "-"
    });
    if (error) throw new Error(error.message);

    const idx = this.cache.barang.findIndex(item => Number(item.id) === Number(barang_id));
    if (idx !== -1) {
      this.cache.barang[idx].lokasi = result.lokasi;
    }
    if (result.record) {
      this.cache.mutasi_lokasi.unshift(result.record);
    }
    return result;
  }

  getPelacakanTujuan(barangId) {
    const allOutbound = this.getAll("barang_keluar").filter(
      item => Number(item.barang_id) === Number(barangId)
    );

    const destinationMap = {};
    allOutbound.forEach(item => {
      const destRaw = (item.tujuan || "Tanpa Tujuan").trim();
      const destKey = destRaw.toLowerCase();
      if (!destinationMap[destKey]) {
        destinationMap[destKey] = {
          tujuan: destRaw,
          alamat: item.alamat_tujuan || "-",
          total_keluar: 0,
          transaksi_terakhir: item.tanggal,
          daftar_transaksi: []
        };
      }
      destinationMap[destKey].total_keluar += Number(item.jumlah);
      destinationMap[destKey].daftar_transaksi.push(item);
      if (new Date(item.tanggal) > new Date(destinationMap[destKey].transaksi_terakhir)) {
        destinationMap[destKey].transaksi_terakhir = item.tanggal;
      }
    });

    return {
      totalSemuaKeluar: allOutbound.reduce((acc, curr) => acc + Number(curr.jumlah), 0),
      destinasiList: Object.values(destinationMap).sort((a, b) => b.total_keluar - a.total_keluar),
      riwayatLengkap: allOutbound.sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal))
    };
  }

  // Backup aman: tidak pernah mengekspor kredensial users
  async exportDatabaseJSON() {
    this.assertWritePermission("users", "read_backup");
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    await this.fetchAllRemote();
    const backup = {
      version: CONFIG.VERSION,
      company: CONFIG.APP_NAME,
      exported_at: new Date().toISOString(),
      data: {
        kategori: this.getAll("kategori"),
        barang: this.getAll("barang"),
        barang_masuk: this.getAll("barang_masuk"),
        barang_keluar: this.getAll("barang_keluar"),
        surat_jalan: this.getAll("surat_jalan"),
        stok_opname: this.getAll("stok_opname"),
        retur_barang: this.getAll("retur_barang"),
        mutasi_lokasi: this.getAll("mutasi_lokasi")
      }
    };
    return JSON.stringify(backup, null, 2);
  }

  async resetDatabase() {
    if (!this.client) throw new Error("Tidak ada koneksi Supabase.");
    await this.fetchAllRemote();
    return true;
  }
}

const db = new StorageManager();
