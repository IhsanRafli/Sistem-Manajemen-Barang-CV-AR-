const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const {
  createAppServer,
  resolveAllowedStaticFile,
  SAFE_BARANG_COLUMNS
} = require('../server');

function invokeServer(server, { method = 'GET', url = '/', headers = {} } = {}) {
  return new Promise(resolve => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = headers;

    const chunks = [];
    let statusCode = 0;
    let resHeaders = {};

    const res = new EventEmitter();
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      resHeaders = hdrs;
    };
    res.write = chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    res.end = chunk => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      resolve({
        statusCode,
        headers: resHeaders,
        body: Buffer.concat(chunks).toString('utf8')
      });
    };

    server.emit('request', req, res);
  });
}

test('resolveAllowedStaticFile blocks sensitive files and traversal', () => {
  const blocked = [
    '/.env',
    '/.env.example',
    '/..%2f.env',
    '/data/imported_barang.json',
    '/data/katalog_publik.json',
    '/daftar-barang (1).xlsx',
    '/scripts/import_barang.py',
    '/supabase_schema.sql',
    '/supabase/migrations/20261210_001_security_auth_rls.sql',
    '/package.json',
    '/server.js',
    '/README.md',
    '/js/../../.env',
    '/js/config.txt',
    '/css/style.js',
    '/js/sub/nested.js',
    '/bad\0path'
  ];
  for (const p of blocked) {
    assert.equal(resolveAllowedStaticFile(p), null, `Expected ${p} to be blocked`);
  }

  assert.equal(path.basename(resolveAllowedStaticFile('/')), 'index.html');
  assert.equal(path.basename(resolveAllowedStaticFile('/index.html')), 'index.html');
  assert.equal(path.basename(resolveAllowedStaticFile('/vendor/supabase.js')), 'supabase.js');
  assert.equal(path.basename(resolveAllowedStaticFile('/css/style.css')), 'style.css');
  assert.equal(path.basename(resolveAllowedStaticFile('/js/barang.js')), 'barang.js');
});

test('SAFE_BARANG_COLUMNS excludes harga_beli and password', () => {
  const cols = SAFE_BARANG_COLUMNS.split(',');
  assert.ok(cols.includes('harga_jual'));
  assert.ok(!cols.includes('harga_beli'));
  assert.ok(!cols.includes('password'));
});

test('HTTP server enforces security headers, blocks .env/data, and requires Bearer auth on /api/barang', async () => {
  const server = createAppServer();

  const envRes = await invokeServer(server, { url: '/.env' });
  assert.equal(envRes.statusCode, 404);

  const dataRes = await invokeServer(server, { url: '/data/imported_barang.json' });
  assert.equal(dataRes.statusCode, 404);

  const statusRes = await invokeServer(server, { url: '/api/status' });
  assert.equal(statusRes.statusCode, 200);
  assert.equal(statusRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(statusRes.headers['X-Frame-Options'], 'DENY');
  assert.equal(statusRes.headers['Access-Control-Allow-Origin'], undefined);

  const barangUnauth = await invokeServer(server, { url: '/api/barang' });
  assert.ok([401, 503].includes(barangUnauth.statusCode));

  const katUnauth = await invokeServer(server, { url: '/api/kategori' });
  assert.ok([401, 503].includes(katUnauth.statusCode));

  const configRes = await invokeServer(server, { url: '/js/config.js' });
  assert.equal(configRes.statusCode, 200);
  assert.ok(!configRes.body.includes('INITIAL_BARANG'));
  assert.ok(!configRes.body.includes('INITIAL_USERS'));

  const vercelConfigRes = await invokeServer(server, { url: '/api/config.js' });
  assert.equal(vercelConfigRes.statusCode, 200);
  assert.ok(vercelConfigRes.body.includes('SUPABASE_CONFIG'));
});
