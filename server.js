/**
 * Server REST API & Static File Server (Hardened)
 * PT. TEKNOLOGI HANDAL NUSANTARA
 * Terintegrasi dengan Supabase Cloud (Multi-user & Real-time)
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '';

let supabaseUrl = process.env.SUPABASE_URL || '';
let supabaseKey = process.env.SUPABASE_ANON_KEY || '';
const isConfiguredValue = value =>
  Boolean(value) && !value.includes('[TEMPEL_') && !value.includes('YOUR_');

if (!isConfiguredValue(supabaseUrl) || !isConfiguredValue(supabaseKey)) {
  try {
    const configPath = path.join(PUBLIC_DIR, 'js', 'config.js');
    if (fs.existsSync(configPath)) {
      const configStr = fs.readFileSync(configPath, 'utf-8');
      const urlM = configStr.match(/URL:\s*["']([^"']+)["']/);
      const keyM = configStr.match(/ANON_KEY:\s*["']([^"']+)["']/);
      if (urlM && urlM[1] && isConfiguredValue(urlM[1])) supabaseUrl = urlM[1];
      if (keyM && keyM[1] && isConfiguredValue(keyM[1])) supabaseKey = keyM[1];
    }
  } catch (e) {
    console.error('Gagal membaca js/config.js:', e.message);
  }
}

const isSupabaseConfigured = Boolean(
  isConfiguredValue(supabaseUrl) && isConfiguredValue(supabaseKey)
);

function createSupabaseForRequest(accessToken = '') {
  if (!isSupabaseConfigured) return null;
  const options = { auth: { persistSession: false } };
  if (accessToken) {
    options.global = { headers: { Authorization: `Bearer ${accessToken}` } };
  }
  return createClient(supabaseUrl, supabaseKey, options);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject'
};

// Kolom aman untuk API tanpa mengekspos harga_beli
const SAFE_BARANG_COLUMNS = [
  'id', 'kode', 'nama_barang', 'nama', 'kategori', 'kategori_id', 'kategori_nama',
  'merek', 'satuan', 'satuan_2', 'rasio_satuan_2', 'stok_saat_ini', 'stok',
  'stok_minimum', 'status', 'lokasi', 'deskripsi', 'barcode', 'jenis',
  'harga_jual', 'foto', 'is_active', 'created_at', 'updated_at'
].join(',');

function buildSecurityHeaders(req) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https://*.supabase.co",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "frame-ancestors 'none'"
    ].join('; ')
  };

  if (ALLOWED_ORIGIN && req.headers.origin === ALLOWED_ORIGIN) {
    headers['Access-Control-Allow-Origin'] = ALLOWED_ORIGIN;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

/**
 * Resolves static asset paths against a strict allowlist so dotfiles (.env),
 * data/, scripts/, SQL schemas, and spreadsheets can never be served over HTTP.
 */
function resolveAllowedStaticFile(pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (decodedPath === '/' || decodedPath === '') {
    decodedPath = '/index.html';
  }

  if (decodedPath.includes('\0') || decodedPath.includes('\\')) return null;
  const segments = decodedPath.split('/').filter(Boolean);
  if (segments.some(seg => seg === '.' || seg === '..' || seg.startsWith('.'))) {
    return null;
  }

  if (decodedPath === '/index.html') {
    return path.join(PUBLIC_DIR, 'index.html');
  }

  if (decodedPath === '/vendor/supabase.js') {
    return path.join(PUBLIC_DIR, 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js');
  }

  if (segments.length === 2 && (segments[0] === 'css' || segments[0] === 'js')) {
    const ext = path.extname(segments[1]).toLowerCase();
    const expectedExt = segments[0] === 'css' ? '.css' : '.js';
    if (ext !== expectedExt) return null;
    const baseDir = path.resolve(PUBLIC_DIR, segments[0]);
    const target = path.resolve(baseDir, segments[1]);
    if (!target.startsWith(baseDir + path.sep)) return null;
    return target;
  }

  return null;
}

async function fetchAllPaginated(client, table, columns = '*') {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

function createAppServer() {
  return http.createServer(async (req, res) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', 'http://localhost');
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Permintaan URL tidak valid.' }));
      return;
    }

    const pathname = parsedUrl.pathname;
    const secHeaders = buildSecurityHeaders(req);

    const sendJson = (statusCode, data) => {
      const headers = {
        ...secHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      };
      if (secHeaders['Access-Control-Allow-Origin']) {
        headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
        headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
      }
      res.writeHead(statusCode, headers);
      res.end(JSON.stringify(data));
    };

    if (req.method === 'OPTIONS') {
      const headers = { ...secHeaders };
      if (secHeaders['Access-Control-Allow-Origin']) {
        headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
        headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
      }
      res.writeHead(204, headers);
      res.end();
      return;
    }

    if ((pathname === '/js/config.js' || pathname === '/api/config.js') && req.method === 'GET') {
      const configPath = path.join(PUBLIC_DIR, 'js', 'config.js');
      fs.readFile(configPath, 'utf8', (error, contents) => {
        if (error) {
          console.error('Gagal membaca konfigurasi aplikasi:', error.message);
          return sendJson(500, { error: 'Konfigurasi aplikasi tidak dapat dibaca.' });
        }
        const configured = contents
          .replace(/URL:\s*["'][^"']*["']/, `URL: ${JSON.stringify(supabaseUrl)}`)
          .replace(/ANON_KEY:\s*["'][^"']*["']/, `ANON_KEY: ${JSON.stringify(supabaseKey)}`);
        res.writeHead(200, {
          ...secHeaders,
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'no-store'
        });
        res.end(configured);
      });
      return;
    }

    if (pathname === '/api/status' && req.method === 'GET') {
      return sendJson(200, {
        status: 'ok',
        supabase_configured: isSupabaseConfigured,
        server_time: new Date().toISOString()
      });
    }

    if ((pathname === '/api/barang' || pathname === '/api/kategori') && req.method === 'GET') {
      if (!isSupabaseConfigured) return sendJson(503, { error: 'Supabase belum dikonfigurasi.' });

      const token = extractBearerToken(req);
      if (!token) {
        return sendJson(401, { error: 'Autentikasi Bearer token diperlukan.' });
      }

      const reqClient = createSupabaseForRequest(token);
      try {
        const { data: userData, error: authError } = await reqClient.auth.getUser(token);
        if (authError || !userData?.user) {
          return sendJson(401, { error: 'Sesi atau token tidak valid.' });
        }

        const table = pathname === '/api/barang' ? 'barang' : 'kategori';
        const columns = pathname === '/api/barang' ? SAFE_BARANG_COLUMNS : '*';
        const data = await fetchAllPaginated(reqClient, table, columns);
        return sendJson(200, data);
      } catch (err) {
        console.error(`Gagal mengambil data ${pathname} dari Supabase:`, err.message);
        return sendJson(502, { error: 'Gagal mengambil data dari Supabase.' });
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(405, { error: 'Metode HTTP tidak diizinkan.' });
    }

    const filePath = resolveAllowedStaticFile(pathname);
    if (!filePath) {
      res.writeHead(404, { ...secHeaders, 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>404 - Halaman atau Berkas Tidak Ditemukan</h2>');
      return;
    }

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { ...secHeaders, 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>404 - Halaman atau Berkas Tidak Ditemukan</h2>');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      res.writeHead(200, {
        ...secHeaders,
        'Content-Type': contentType,
        'Cache-Control': 'no-cache'
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    });
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`\n===============================================================`);
    console.log(` PT. TEKNOLOGI HANDAL NUSANTARA - SISTEM MANAJEMEN STOK BARANG `);
    console.log(`===============================================================`);
    console.log(` Server aktif dan berjalan di: http://localhost:${PORT}`);
    console.log(` Status Supabase Database   : ${isSupabaseConfigured ? '🟢 TERKONFIGURASI' : '🟡 BELUM DIKONFIGURASI'}`);
    if (!isSupabaseConfigured) {
      console.log(`  -> Masukkan URL & Anon Key di .env atau js/config.js`);
    }
    console.log(` Tekan CTRL+C untuk menghentikan server.\n`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  createAppServer,
  resolveAllowedStaticFile,
  SAFE_BARANG_COLUMNS
};
