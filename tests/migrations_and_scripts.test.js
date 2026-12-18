const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('SQL migrations exist and enforce security, RLS, and stock constraints', () => {
  const m1 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261210_001_security_auth_rls.sql'), 'utf8');
  const m2 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261210_002_integrity_constraints_indexes.sql'), 'utf8');
  const m3 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261210_003_warehouse_modules_opname_retur_mutasi.sql'), 'utf8');
  const m4 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261210_004_self_registration_trigger.sql'), 'utf8');
  const m5 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/20261211_005_admin_role_access.sql'), 'utf8');

  assert.ok(m1.includes('DROP COLUMN IF EXISTS password'));
  assert.ok(m1.includes('CREATE TABLE IF NOT EXISTS public.barang_harga_modal'));
  assert.ok(m1.includes('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon'));
  assert.ok(!/CREATE POLICY[^\n]+USING\s*\(\s*true\s*\)/i.test(m1), 'Migration 001 must not create USING (true) policies');
  assert.ok(m1.includes('SET search_path = public, pg_temp'));

  assert.ok(m2.includes('CHECK (stok_saat_ini >= 0)'));
  assert.ok(m2.includes('CHECK (jumlah > 0)'));
  assert.ok(m2.includes('protect_barang_stock_columns'));
  assert.ok(m2.includes('kategori_id_seq'));

  assert.ok(m3.includes('CREATE OR REPLACE FUNCTION public.create_barang_with_opening_stock'));
  assert.ok(m3.includes('CREATE OR REPLACE FUNCTION public.record_multi_outbound'));
  assert.ok(m3.includes('CREATE OR REPLACE FUNCTION public.record_stock_opname'));
  assert.ok(m3.includes('CREATE OR REPLACE FUNCTION public.record_stock_return'));
  assert.ok(m3.includes('CREATE OR REPLACE FUNCTION public.record_location_transfer'));

  assert.ok(m4.includes('CREATE OR REPLACE FUNCTION public.handle_new_auth_user'));
  assert.ok(m4.includes('CREATE OR REPLACE FUNCTION public.check_registration_availability'));
  assert.ok(m4.includes('AND auth_user_id IS NOT NULL'));
  assert.ok(m4.includes('v_linkable_profile_id'));
  assert.ok(m4.includes(`'Viewer'`));
  assert.ok(m4.includes('AFTER INSERT ON auth.users'));

  const authOnlyPatch = fs.readFileSync(path.join(ROOT, 'supabase/FIX_AUTH_ONLY.sql'), 'utf8');
  assert.ok(authOnlyPatch.includes('v_linkable_profile_id'));

  assert.ok(m5.includes("role IN ('Admin', 'Administrator', 'Staff Gudang', 'Viewer')"));
  assert.ok(m5.includes("IN ('admin', 'administrator')"));
  assert.ok(m5.includes('SELECT public.is_app_admin()'));
  const roleAccessPatch = fs.readFileSync(path.join(ROOT, 'supabase/FIX_ROLE_ACCESS.sql'), 'utf8');
  assert.ok(roleAccessPatch.includes("IN ('admin', 'administrator')"));
});

test('js/config.js and index.html contain no hardcoded credentials or dead seed dumps', () => {
  const configJs = fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8');
  assert.ok(configJs.includes('SUPABASE_CONFIG'));
  assert.ok(!configJs.includes('INITIAL_BARANG'));
  assert.ok(!configJs.includes('INITIAL_USERS'));
  assert.ok(configJs.length < 2048);

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('admin123'));
  assert.ok(!indexHtml.includes('cdn.jsdelivr.net'));
  assert.ok(indexHtml.includes('/vendor/supabase.js'));
  assert.ok(!indexHtml.includes('pattern="[a-zA-Z0-9._-]'));
  assert.ok(indexHtml.includes('id="register-username"'));
  assert.ok(!indexHtml.includes('Hendra Saputra'));
});
