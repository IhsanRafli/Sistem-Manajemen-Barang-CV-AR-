/**
 * Konfigurasi Aplikasi & Koneksi Supabase
 * PT. TEKNOLOGI HANDAL NUSANTARA / EVENTORI INVENTORY
 * Nilai SUPABASE_CONFIG disuntikkan saat runtime oleh server.js dari .env
 */

const SUPABASE_CONFIG = {
  URL: "[TEMPEL_PROJECT_URL_SUPABASE]",
  ANON_KEY: "[TEMPEL_ANON_KEY_SUPABASE]"
};

const CONFIG = {
  APP_NAME: "PT. TEKNOLOGI HANDAL NUSANTARA",
  APP_TAGLINE: "Sistem Informasi Manajemen Stok Barang & Pelacakan Tujuan",
  VERSION: "2.2.0-SUPABASE",
  TIMEZONE: "Asia/Jakarta",
  DEFAULT_ITEMS_PER_PAGE: 25
};
