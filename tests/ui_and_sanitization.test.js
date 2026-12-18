const test = require('node:test');
const assert = require('node:assert/strict');
const UI = require('../js/ui');

test('UI.escapeHtml escapes XSS payloads cleanly', () => {
  const payload = `<img src=x onerror="alert('xss')">&`;
  const escaped = UI.escapeHtml(payload);
  assert.equal(escaped, '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;');
});

test('UI.sanitizeImageSrc rejects dangerous schemes and SVG scripts', () => {
  assert.equal(UI.sanitizeImageSrc('javascript:alert(1)'), '');
  assert.equal(UI.sanitizeImageSrc('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(UI.sanitizeImageSrc('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(
    UI.sanitizeImageSrc('data:image/png;base64,iVBORw0KGgo='),
    'data:image/png;base64,iVBORw0KGgo='
  );
  assert.equal(
    UI.sanitizeImageSrc('https://example.supabase.co/storage/v1/object/sign/a.png'),
    'https://example.supabase.co/storage/v1/object/sign/a.png'
  );
});

test('UI.sanitizeCsvCell neutralizes formula injection and escapes quotes', () => {
  assert.equal(UI.sanitizeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(UI.sanitizeCsvCell('+SUM(A1:A2)'), `"'+SUM(A1:A2)"`);
  assert.equal(UI.sanitizeCsvCell('-100'), `"'-100"`);
  assert.equal(UI.sanitizeCsvCell('@IMPORTXML'), `"'@IMPORTXML"`);
  assert.equal(UI.sanitizeCsvCell('Kabel "NYAF" 2mm'), `"Kabel ""NYAF"" 2mm"`);
});

test('UI.getLocalDateISO uses Asia/Jakarta (WIB) date rather than UTC date', () => {
  // 2026-12-10 18:30:00Z = 2026-12-11 01:30:00 WIB
  const lateNightUtc = new Date('2026-12-10T18:30:00.000Z');
  assert.equal(UI.getLocalDateISO(lateNightUtc, 'Asia/Jakarta'), '2026-12-11');

  const my = UI.getLocalMonthYear('2026-12-01');
  assert.deepEqual(my, { year: 2026, month: 11 });
});
