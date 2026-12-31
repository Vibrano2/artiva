'use strict';
/**
 * Orphan upload cleanup: files under backend/uploads older than 7 days
 * with no Firestore reference are listed (dry-run default). Deletion is
 * deliberately hard to trigger by accident:
 *   node scripts/cleanup-orphan-uploads.js --apply --confirm=DELETE_ORPHANS
 * Safety rules (P2 audit fix):
 * - If ANY reference collection cannot be read, abort: a partial
 *   reference set would misclassify live files as orphans.
 * - If zero references are found but candidate files exist, abort
 *   (wrong project / empty DB must never wipe uploads).
 * - Symlinks are never followed or deleted; only regular files directly
 *   under uploads/<kind>/ are candidates.
 * - At most MAX_DELETE files per run (default 500); rerun to continue.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'uploads');
const MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_DELETE = Math.max(1, Number(process.env.ORPHAN_CLEANUP_MAX_DELETE) || 500);
const COLLECTIONS = [
  'artisanProfiles', 'privateArtisans', 'uploads', 'jobs', 'disputes',
  'guaranteeClaims', 'materialsOrders', 'chatMessages', 'users',
  'organizations', 'supportTickets', 'academyCourses', 'catalogueServices', 'proformas',
];

/** Normalise any stored reference form to uploads/<kind>/<name>. */
function normalizeRef(value) {
  if (typeof value !== 'string') return null;
  let v = value.trim().replace(/\\/g, '/');
  const idx = v.indexOf('uploads/');
  if (idx < 0) return null;
  v = v.slice(idx).split(/[?#]/)[0];
  try { v = decodeURIComponent(v); } catch { /* keep raw */ }
  const parts = v.split('/').filter(Boolean);
  if (parts.length !== 3 || parts[0] !== 'uploads') return null;
  if (parts.some((p) => p === '.' || p === '..')) return null;
  return parts.join('/');
}

function collectRefsFromValue(value, refs) {
  const ref = normalizeRef(value);
  if (ref) { refs.add(ref); return; }
  if (Array.isArray(value)) { value.forEach((v) => collectRefsFromValue(v, refs)); return; }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => collectRefsFromValue(v, refs));
  }
}

async function referencedPaths(db) {
  const refs = new Set();
  for (const col of COLLECTIONS) {
    // No catch: a failed read aborts the whole run (fail closed).
    const snap = await db.collection(col).get();
    snap.docs.forEach((d) => collectRefsFromValue(d.data(), refs));
  }
  // Voice notes live in jobs/{id}/messages subcollection (no top-level
  // chatMessages collection, no uploads ledger): collectionGroup is the
  // only complete reference source. Fail closed if unavailable.
  if (typeof db.collectionGroup !== 'function') {
    throw new Error('collectionGroup unavailable: cannot prove voice-note references, refusing to classify orphans.');
  }
  const messages = await db.collectionGroup('messages').get();
  messages.docs.forEach((d) => collectRefsFromValue(d.data(), refs));
  return refs;
}

function listCandidates(root, refs, nowMs = Date.now()) {
  const candidates = [];
  if (!fs.existsSync(root)) return candidates;
  const KINDS = new Set(['artisan-photos', 'id-documents', 'proforma',
    'dispute-evidence', 'guarantee-evidence', 'materials-delivery', 'chat-voice']);
  for (const kind of fs.readdirSync(root)) {
    if (!KINDS.has(kind)) continue;
    const dir = path.join(root, kind);
    const dirStat = fs.lstatSync(dir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name);
      const st = fs.lstatSync(abs);
      if (st.isSymbolicLink() || !st.isFile()) continue;
      const rel = `uploads/${kind}/${name}`;
      if (nowMs - st.mtimeMs < MIN_AGE_MS || refs.has(rel)) continue;
      candidates.push({ abs, rel, size: st.size });
    }
  }
  return candidates;
}

async function run({ db, root = ROOT, apply = false, confirm = null, log = console.log } = {}) {
  if (apply && confirm !== 'DELETE_ORPHANS') {
    throw new Error('Refusing to delete: pass --apply --confirm=DELETE_ORPHANS');
  }
  const refs = await referencedPaths(db);
  const candidates = listCandidates(root, refs);
  if (apply && refs.size === 0 && candidates.length > 0) {
    throw new Error('Refusing to delete: zero Firestore references found but candidate files exist (wrong project or empty database?).');
  }
  let orphans = 0; let bytes = 0; let deleted = 0;
  for (const c of candidates) {
    orphans += 1; bytes += c.size;
    if (apply && deleted >= MAX_DELETE) {
      log(`SKIP (per-run cap ${MAX_DELETE}) ${c.rel} ${c.size} bytes`);
      continue;
    }
    log(`${apply ? 'DELETE' : 'ORPHAN'} ${c.rel} ${c.size} bytes`);
    if (apply) { fs.unlinkSync(c.abs); deleted += 1; }
  }
  log(`${orphans} orphan uploads, ${bytes} bytes${apply ? `, ${deleted} deleted` : ' (dry-run, use --apply --confirm=DELETE_ORPHANS to delete)'}`);
  return { orphans, bytes, deleted, refs: refs.size };
}

if (require.main === module) {
  const fb = require('../src/config/firebase');
  run({
    db: fb.db,
    apply: process.argv.includes('--apply'),
    confirm: (process.argv.find((a) => a.startsWith('--confirm=')) || '').split('=')[1] || null,
  }).catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { normalizeRef, collectRefsFromValue, referencedPaths, listCandidates, run, COLLECTIONS };
