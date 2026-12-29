/**
 * i18n checks: key parity across locales (missing/extra = fail), no empty
 * strings, placeholder parity, fallback + interpolation + formatting, and
 * a coverage summary (core keys translated, t() usage across screens).
 * Run: npm run test:i18n
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  LANGUAGES, detectLanguage, formatCurrency, formatDate,
  formatNumber, loadLanguage, translate,
} from '../src/i18n/index.js';
import en from '../src/i18n/locales/en.js';
import ha from '../src/i18n/locales/ha.js';
import yo from '../src/i18n/locales/yo.js';
import ig from '../src/i18n/locales/ig.js';
import pcm from '../src/i18n/locales/pcm.js';

const MESSAGES = { en, ha, yo, ig, pcm };
// Lazy locale loading must populate the runtime dictionary too.
await loadLanguage('pcm');

function flatten(obj, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') flatten(value, path, out);
    else out[path] = value;
  }
  return out;
}

const flat = Object.fromEntries(
  Object.entries(MESSAGES).map(([code, messages]) => [code, flatten(messages)]),
);
const sourceKeys = Object.keys(flat.en).sort();
assert.ok(sourceKeys.length >= 150, `expected a substantial core dictionary, got ${sourceKeys.length}`);

for (const { code } of LANGUAGES) {
  const keys = Object.keys(flat[code]).sort();
  assert.deepEqual(keys, sourceKeys, `${code}: key parity with en (missing/extra keys)`);
  for (const key of sourceKeys) {
    const value = flat[code][key];
    assert.equal(typeof value, 'string', `${code}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${code}.${key} must not be empty`);
    const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    assert.deepEqual(
      placeholders(value), placeholders(flat.en[key]),
      `${code}.${key} placeholder parity`,
    );
  }
}

// Fallback + interpolation
assert.equal(translate('ha', 'no.such.key'), 'no.such.key');
assert.equal(translate('xx', 'common.save'), flat.en['common.save']);
assert.match(translate('en', 'find.completedJobs', { count: 7 }), /7/);
assert.match(translate('pcm', 'checkout.payNow', { amount: '₦5,000' }), /₦5,000/);

// Detection + persistence contract
const storage = { getItem: (k) => (k === 'artiva_language' ? 'yo' : null) };
assert.equal(detectLanguage(storage, 'en-US'), 'yo');
assert.equal(detectLanguage({ getItem: () => 'fr' }, 'ha-NG'), 'ha');
assert.equal(detectLanguage({ getItem: () => null }, 'fr-FR'), 'en');

// Formatting per locale (NGN everywhere; pcm formats as en-NG by design)
for (const { code } of LANGUAGES) {
  assert.match(formatCurrency(code, 15000), /15,000|15 000/, `${code} currency`);
  assert.ok(formatNumber(code, 1234).length > 0, `${code} number`);
  assert.ok(formatDate(code, '2026-12-24').length > 0, `${code} date`);
}
assert.equal(formatCurrency('en', 'junk'), '₦-');

// Coverage summary: which screens/components actually call t()
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(jsx|js)$/.test(name)) out.push(path);
  }
  return out;
}
const screenFiles = walk('src/screens');
const componentFiles = walk('src/components');
const usesT = (file) => /\bt\('/.test(readFileSync(file, 'utf8'));
const migratedScreens = screenFiles.filter(usesT);
const migratedComponents = componentFiles.filter(usesT);

console.log(`i18n OK: ${sourceKeys.length} core keys × ${LANGUAGES.length} locales, full parity`);
for (const { code, label } of LANGUAGES) {
  console.log(`  ${code} (${label}): ${Object.keys(flat[code]).length}/${sourceKeys.length} core keys (100%)`);
}
console.log(
  `  t() usage: ${migratedScreens.length}/${screenFiles.length} screens, `
  + `${migratedComponents.length}/${componentFiles.length} components `
  + '(long-tail/admin copy still English — see docs/I18N.md)',
);
