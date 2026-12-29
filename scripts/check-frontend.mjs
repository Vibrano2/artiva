#!/usr/bin/env node
/**
 * Frontend launch checks (checklist 11-20, 24-27, 30): static, no deps.
 * Run: node scripts/check-frontend.mjs   (exit 1 on any failure)
 * Covers: robots/llms/sitemap honesty, single canonical, JSON-LD parse,
 * internal-link targets + orphan public pages, img alt/loading,
 * clickable-div / href="#" bans, contrast tokens, secret scan.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let failures = 0;
const fail = (msg) => { failures += 1; console.error(`FAIL ${msg}`); };
const ok = (msg) => console.log(`ok   ${msg}`);

function walk(dir, exts) {
  const out = [];
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(rel, exts));
    else if (exts.some((e) => entry.name.endsWith(e))) out.push(rel);
  }
  return out;
}
const srcFiles = walk('src', ['.jsx', '.js']);
const srcText = new Map(srcFiles.map((f) => [f, read(f)]));
const allSrc = [...srcText.values()].join('\n');

/* ---- routes: parse siteRoutes without importing browser code ---- */
const routesSrc = read('src/utils/siteRoutes.js');
const screenPaths = {};
for (const m of routesSrc.matchAll(/(\w+):\s*'(\/[^']*)'/g)) screenPaths[m[1]] = m[2];
const staticPaths = [...routesSrc.matchAll(/STATIC_PUBLIC_PATHS = \[([\s\S]*?)\];/g)]
  .flatMap((m) => [...m[1].matchAll(/'(\/[^']*)'/g)].map((x) => x[1]));
const knownPaths = new Set(Object.values(screenPaths));
const dynamicPrefixes = ['/artisan/', '/services/', '/catalogue/', '/help-center/'];

/* ---- 11/13/17 robots + sitemap + llms ---- */
const robots = read('public/robots.txt');
for (const needle of ['Disallow: /admin', 'Disallow: /login', 'GPTBot', 'ClaudeBot',
  'Google-Extended', 'OAI-SearchBot', 'Sitemap: https://myartiva.app/sitemap.xml']) {
  if (!robots.includes(needle)) fail(`robots.txt missing ${needle}`);
}
// Sitemap is dynamic: .htaccess 301s /sitemap.xml to the backend sitemap
// (artisan/catalogue/service URLs); there is no static sitemap.xml.
const htaccess = read('public/.htaccess');
if (!htaccess.includes('RewriteRule ^sitemap\\.xml$ https://api.myartiva.app/sitemap.xml [R=301,L]')) {
  fail('.htaccess must 301 /sitemap.xml to the dynamic backend sitemap');
}
if (existsSync(join(root, 'public/sitemap.xml'))) fail('static public/sitemap.xml must not shadow the dynamic sitemap');
for (const path of staticPaths) {
  if (!knownPaths.has(path)) fail(`STATIC_PUBLIC_PATHS ${path} is not a real route`);
}
const llms = read('public/llms.txt');
for (const path of staticPaths) {
  if (!llms.includes(`https://myartiva.app${path}`)) fail(`llms.txt missing ${path}`);
}
if (/\+234|\b0803\b|\d+ [A-Z][a-z]+ (Road|Street|Avenue)/.test(llms)) fail('llms.txt appears to invent contact details');
ok('robots/llms/sitemap honest + complete for static routes');

/* ---- 12/14 index.html canonical + schema ---- */
const indexHtml = read('index.html');
if ((indexHtml.match(/rel="canonical"/g) || []).length !== 1) fail('index.html must have exactly one canonical');
if ((indexHtml.match(/name="robots"/g) || []).length !== 1) fail('index.html must have exactly one robots meta');
const ld = indexHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
try {
  const parsed = JSON.parse(ld[1]);
  const types = parsed['@graph'].map((n) => n['@type']);
  for (const t of ['Organization', 'WebSite', 'Service']) {
    if (!types.includes(t)) fail(`JSON-LD missing ${t}`);
  }
  const flat = JSON.stringify(parsed);
  for (const banned of ['aggregateRating', 'review', 'telephone', 'streetAddress', 'openingHours']) {
    if (flat.includes(`"${banned}"`)) fail(`JSON-LD must not claim ${banned} (unverified)`);
  }
} catch { fail('index.html JSON-LD does not parse'); }
ok('index.html canonical/robots/JSON-LD');

/* ---- 16 internal links + orphans ---- */
const appSrc = read('src/App.jsx');
const handledScreens = new Set([...appSrc.matchAll(/case '([a-z_]+)':/g)].map((m) => m[1]));
for (const m of allSrc.matchAll(/navigateTo\('([a-z_]+)'/g)) {
  if (!handledScreens.has(m[1]) && m[1] !== 'not_found') fail(`navigateTo('${m[1]}') has no screen in App.jsx`);
}
for (const [file, text] of srcText) {
  for (const m of text.matchAll(/href="(\/[a-z0-9\/-]*)"/g)) {
    const path = m[1];
    if (knownPaths.has(path)) continue;
    if (dynamicPrefixes.some((p) => path.startsWith(p))) continue;
    if (existsSync(join(root, 'public', path))) continue;
    fail(`${file}: broken internal href ${path}`);
  }
  if (text.includes('href="#"')) fail(`${file}: href="#" placeholder link`);
}
// Every static public page must be linked from footer or nav (no orphans).
const chrome = read('src/components/Footer.jsx') + read('src/components/Navbar.jsx');
for (const path of staticPaths) {
  if (path !== '/' && !chrome.includes(`'${path}'`) && !chrome.includes(`"${path}"`)) {
    fail(`orphan public page ${path}: not linked in Footer/Navbar`);
  }
}
ok('internal links resolve; no orphan static public pages');

/* ---- 18/27 images + interactive semantics ---- */
for (const [file, text] of srcText) {
  for (const m of text.matchAll(/<img\b[^>]*>/gs)) {
    if (!/\balt=/.test(m[0])) fail(`${file}: <img> without alt`);
    if (!file.endsWith('ArtivaLogo.jsx') && !/\bloading=/.test(m[0])) {
      fail(`${file}: <img> without loading attr`);
    }
  }
  if (/<(div|span)[^>]*\bonClick=/.test(text)) fail(`${file}: clickable div/span (use button/a)`);
}
if (!read('src/index.css').includes(':focus-visible')) fail('index.css missing :focus-visible');
if (!appSrc.includes('Skip to main content')) fail('App.jsx missing skip link');
ok('img alt/loading, no clickable divs, focus-visible, skip link');

/* ---- 27 contrast tokens (WCAG AA 4.5:1 normal text) ---- */
function luminance(hex) {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const pairs = [
  ['147A84', 'FFFFFF', 'primary on white'],
  ['FFFFFF', '147A84', 'white on primary'],
  ['0E5C63', 'FFFFFF', 'primary-dark on white'],
  ['0E3B40', 'F4F8F8', 'navy on app bg'],
  ['CBD5E1', '06151F', 'footer text on dark'],
  ['16D4C6', '06151F', 'accent on dark'],
  ['475569', 'FFFFFF', 'slate-600 on white'],
];
for (const [fg, bg, label] of pairs) {
  const r = ratio(fg, bg);
  if (r < 4.5) fail(`contrast ${label} #${fg}/#${bg} = ${r.toFixed(2)} < 4.5`);
  else ok(`contrast ${label} ${r.toFixed(2)}:1`);
}

/* ---- 24/25/26/30/5/9 wiring present ---- */
const wiring = [
  ['src/utils/consent.js', 'globalPrivacyControl', 'GPC detection'],
  ['src/utils/consent.js', "'consent', 'default'", 'Consent Mode defaults'],
  ['src/components/ConsentBanner.jsx', 'Reject non-essential', 'consent reject'],
  ['src/utils/attribution.js', 'utm_source', 'UTM capture'],
  ['src/components/Turnstile.jsx', 'VITE_TURNSTILE_SITE_KEY', 'Turnstile env gate'],
  ['src/utils/errorReporting.js', 'VITE_ERROR_REPORT_URL', 'error reporting env gate'],
  ['src/config/firebase.js', 'hasAnalyticsConsent', 'analytics consent gate'],
];
for (const [file, needle, label] of wiring) {
  if (!read(file).includes(needle)) fail(`${label} missing in ${file}`);
}
ok('consent/GPC/UTM/Turnstile/error-reporting wiring');

/* ---- secret scan (frontend only) ---- */
const secretPatterns = [
  /sk_live_[A-Za-z0-9]+/, /sk_test_[A-Za-z0-9]+/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/, /ghp_[A-Za-z0-9]{20,}/,
];
for (const [file, text] of srcText) {
  for (const pattern of secretPatterns) {
    if (pattern.test(text)) fail(`${file}: possible secret matching ${pattern}`);
  }
}
ok('secret scan clean');

if (failures) {
  console.error(`\n${failures} frontend check(s) failed`);
  process.exit(1);
}
console.log('\nAll frontend checks passed');
