# SISTEM MANAJEMEN STOK BARANG & PELACAKAN TUJUAN
## PT. TEKNOLOGI HANDAL NUSANTARA

Aplikasi sistem informasi manajemen gudang dan persediaan internal perusahaan untuk mencatat data master barang, memantau level stok secara real-time, mengelola pengadaan barang masuk, memvalidasi dan melacak distribusi barang keluar (termasuk Surat Jalan multi-item), serta mencatat stok opname, retur barang, mutasi lokasi rak, dan laporan inventaris.

---

## 1. TECH STACK YANG DIGUNAKAN

- **Frontend:** HTML5, CSS3 responsif + Print A4 (`css/print.css`), Vanilla JS modular (`js/*.js`), serta bundle `@supabase/supabase-js` lokal (`/vendor/supabase.js`).
- **Backend Static/API Server:** Node.js HTTP server (`server.js`) dengan *allowlist* berkas statis, header keamanan (`CSP`, `X-Frame-Options`, `nosniff`), dan endpoint terautentikasi Bearer JWT.
- **Database, Auth, Storage & Realtime:** Supabase PostgreSQL + Supabase Auth + Supabase Storage (`barang-images`) + Realtime (khusus tabel inventaris).
- **Skrip Utilitas:** Node.js (`scripts/migrate_to_supabase.js`, `scripts/provision_auth_users.js`) & Python (`scripts/import_barang.py`, `requirements.txt`).

---

## 2. STRUKTUR FOLDER PROYEK

```
d:\APP Video\
├── index.html                        # Halaman utama SPA
├── server.js                         # Server HTTP Node.js (allowlist statis & API terautentikasi)
├── package.json                      # Skrip start, test, lint:syntax, migrate:supabase, provision:auth
├── requirements.txt                  # Dependensi Python untuk import Excel
├── supabase_schema.sql               # Skema baseline awal
├── supabase/
│   └── migrations/
│       ├── 20261210_001_security_auth_rls.sql
│       ├── 20261210_002_integrity_constraints_indexes.sql
│       ├── 20261210_003_warehouse_modules_opname_retur_mutasi.sql
│       └── 20261210_004_self_registration_trigger.sql
├── css/
│   ├── style.css
│   ├── components.css
│   └── print.css
├── js/
│   ├── config.js                     # Metadata aplikasi & placeholder runtime injection
│   ├── storage.js                    # Klien Supabase, cache, RPC stok & storage bucket
│   ├── ui.js                         # Sanitasi XSS/CSV, format WIB/Rupiah, modal & toast
│   ├── auth.js                       # Supabase Auth (signInWithPassword, reset password, RBAC)
│   ├── navigation.js                 # Router tab aplikasi & mobile drawer
│   ├── dashboard.js                  # Metrik KPI, peringatan stok, grafik 6 bulan riil
│   ├── barang.js                     # Katalog master barang, barcode search, soft delete
│   ├── barangMasuk.js                # Penerimaan barang masuk
│   ├── barangKeluar.js               # Pengeluaran barang, Surat Jalan multi-item, pelacakan tujuan
│   ├── gudangLanjutan.js             # Stok Opname, Retur Barang, Mutasi Lokasi/Rak
│   ├── laporan.js                    # Laporan stok & mutasi periode + ekspor CSV aman
│   ├── userManagement.js             # Manajemen profil user, audit log, & backup JSON aman
│   └── app.js                        # Bootstrap aplikasi & koordinasi sesi
├── scripts/
│   ├── import_barang.py              # Konversi & normalisasi Excel ke JSON (data/)
│   ├── migrate_to_supabase.js        # Migrasi JSON ke Supabase (memakai SERVICE_ROLE_KEY)
│   └── provision_auth_users.js       # Membuat/menautkan akun Supabase Auth ke public.users
└── tests/                            # Automated test suite (node --test)
```

---

## 3. LANGKAH SETUP & MIGRASI (DEV / STAGING TERLEBIH DAHULU)

1. **Konfigurasi Environment**
   - Salin `.env.example` menjadi `.env`.
   - Isi `SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan (khusus skrip admin/migrasi lokal) `SUPABASE_SERVICE_ROLE_KEY`. Jangan pernah menaruh `SUPABASE_SERVICE_ROLE_KEY` di folder `js/`.
2. **Terapkan Migrasi SQL Secara Berurutan (Dev/Staging dulu!)**
   Jalankan melalui **Supabase Dashboard -> SQL Editor** secara berurutan:
   1. `supabase/migrations/20261210_001_security_auth_rls.sql`
   2. `supabase/migrations/20261210_002_integrity_constraints_indexes.sql`
   3. `supabase/migrations/20261210_003_warehouse_modules_opname_retur_mutasi.sql`
   4. `supabase/migrations/20261210_004_self_registration_trigger.sql` (registrasi mandiri via tab **Daftar Akun** dengan role default `Viewer`; setelah daftar, pengguna harus masuk secara manual)
   5. `supabase/migrations/20261211_005_admin_role_access.sql` (Admin/Administrator dapat mengubah data; role lain hanya baca)
   - Jika migrasi 004 sudah pernah diterapkan sebelumnya, jalankan `supabase/FIX_AUTH_ONLY.sql` untuk memperbarui fungsi registrasi dan login.
   - Jika migrasi 001–004 sudah pernah diterapkan, jalankan `supabase/FIX_ROLE_ACCESS.sql` untuk memperbarui hak akses.
3. **Provisioning Akun Supabase Auth**
   ```powershell
   npm install
   $env:ADMIN_INITIAL_PASSWORD="GantiPasswordKuatAnda!"
   npm run provision:auth
   ```
4. **Migrasi Data Master (Opsional jika database kosong)**
   ```powershell
   npm run migrate:supabase
   ```
5. **Menjalankan Aplikasi & Pengujian**
   ```powershell
   npm run lint:syntax
   npm test
   npm start
   ```
   Akses aplikasi di `http://localhost:3000`.

## 4. DEPLOY KE VERCEL

1. Import repository GitHub ini ke Vercel sebagai project baru.
2. Atur environment variables untuk **Preview** dan **Production**:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
3. Deploy. Konfigurasi `vercel.json` menjalankan build aset frontend dan menyediakan API melalui Vercel Function.

Jangan tambahkan `SUPABASE_SERVICE_ROLE_KEY` ke project Vercel. Build frontend hanya menerima URL Supabase dan anon key; jangan commit `.env`. Untuk deploy melalui CLI, jalankan `npx vercel login`, lalu `npx vercel --prod`.
