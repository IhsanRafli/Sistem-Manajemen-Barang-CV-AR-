const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const outputDir = path.join(projectRoot, 'dist');

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
fs.copyFileSync(path.join(projectRoot, 'index.html'), path.join(outputDir, 'index.html'));
fs.cpSync(path.join(projectRoot, 'css'), path.join(outputDir, 'css'), { recursive: true });
fs.cpSync(path.join(projectRoot, 'js'), path.join(outputDir, 'js'), { recursive: true });
fs.rmSync(path.join(outputDir, 'js', 'config.js'));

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
