/**
 * Provisioning & Linking Akun Supabase Auth ke Tabel public.users
 * PT. TEKNOLOGI HANDAL NUSANTARA
 *
 * Penggunaan (setelah migrasi SQL 001 diterapkan):
 *   Set SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di .env
 *   Opsional: ADMIN_INITIAL_EMAIL, ADMIN_INITIAL_PASSWORD (untuk bootstrap admin awal)
 *   Jalankan: node scripts/provision_auth_users.js
 */
const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || '';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (!supabaseUrl || !serviceRoleKey) {
  console.error('❌ SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi di .env untuk menjalankan provisioning Auth.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

async function main() {
  const { data: users, error } = await supabase
    .from('users')
    .select('id, username, nama_lengkap, email, role, auth_user_id, is_active')
    .order('id', { ascending: true });

  if (error) {
    console.error('❌ Gagal membaca tabel users:', error.message);
    process.exit(1);
  }

  for (const user of users) {
    if (user.auth_user_id) {
      console.log(`✓ User '${user.username}' sudah terhubung ke Supabase Auth.`);
      continue;
    }

    const email = (user.email && user.email.includes('@'))
      ? user.email.trim().toLowerCase()
      : `${user.username.toLowerCase()}@thn.local`;

    const isDefaultAdmin = user.username === 'admin';
    const password = (isDefaultAdmin && process.env.ADMIN_INITIAL_PASSWORD)
      ? process.env.ADMIN_INITIAL_PASSWORD
      : crypto.randomBytes(16).toString('base64url');

    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        username: user.username,
        nama_lengkap: user.nama_lengkap,
        role: user.role
      }
    });

    if (createErr) {
      console.error(`❌ Gagal membuat Auth user untuk '${user.username}':`, createErr.message);
      continue;
    }

    const { error: updErr } = await supabase
      .from('users')
      .update({ auth_user_id: created.user.id, email })
      .eq('id', user.id);

    if (updErr) {
      console.error(`❌ Gagal menautkan auth_user_id untuk '${user.username}':`, updErr.message);
      continue;
    }

    if (isDefaultAdmin && !process.env.ADMIN_INITIAL_PASSWORD) {
      console.log(`✓ Auth user '${user.username}' (${email}) dibuat. Password acak sementara telah diset; gunakan Reset Password atau set ADMIN_INITIAL_PASSWORD.`);
    } else {
      console.log(`✓ Auth user '${user.username}' (${email}) berhasil dibuat dan ditautkan.`);
    }
  }
}

main();
