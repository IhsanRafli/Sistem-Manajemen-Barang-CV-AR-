const fs = require('fs');
const path = require('path');
require('dotenv').config({ quiet: true });

const projectRoot = path.resolve(__dirname, '..');
const outputDir = path.join(projectRoot, 'dist');
const supabaseUrl = process.env.SUPABASE_URL || '';
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || '';

function isConfiguredValue(value) {
  return Boolean(value) && !value.includes('[TEMPEL_') && !value.includes('YOUR_');
}

if (!isConfiguredValue(supabaseUrl) || !isConfiguredValue(supabaseAnonKey)) {
  throw new Error('SUPABASE_URL dan SUPABASE_ANON_KEY harus diatur di environment build Vercel.');
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
fs.copyFileSync(path.join(projectRoot, 'index.html'), path.join(outputDir, 'index.html'));
fs.cpSync(path.join(projectRoot, 'css'), path.join(outputDir, 'css'), { recursive: true });
fs.cpSync(path.join(projectRoot, 'js'), path.join(outputDir, 'js'), { recursive: true });

const configPath = path.join(outputDir, 'js', 'config.js');
const configContents = fs.readFileSync(configPath, 'utf8')
  .replace(/URL:\s*["'][^"']*["']/, `URL: ${JSON.stringify(supabaseUrl)}`)
  .replace(/ANON_KEY:\s*["'][^"']*["']/, `ANON_KEY: ${JSON.stringify(supabaseAnonKey)}`);

if (configContents.includes('[TEMPEL_')) {
  throw new Error('Template konfigurasi Supabase tidak dapat diproses.');
}

fs.writeFileSync(configPath, configContents);

const vendorSource = path.join(
  projectRoot,
  'node_modules',
  '@supabase',
  'supabase-js',
  'dist',
  'umd',
  'supabase.js'
);
const vendorDir = path.join(outputDir, 'vendor');
fs.mkdirSync(vendorDir, { recursive: true });
fs.copyFileSync(vendorSource, path.join(vendorDir, 'supabase.js'));
