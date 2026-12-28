'use strict';
/**
 * Orphan upload cleanup (audit Medium): files under backend/uploads older
 * than 7 days with no Firestore reference are listed (dry-run default) and
 * deleted only with --apply. Run server-side where serviceAccountKey.json
 * lives: node scripts/cleanup-orphan-uploads.js [--apply]
 */
const fs = require('fs');
const path = require('path');
const fb = require('../src/config/firebase');
const ROOT = path.resolve(__dirname, '..', 'uploads');
const APPLY = process.argv.includes('--apply');
const MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
async function referencedPaths() {
  const refs = new Set();
  const walk = (v) => {
    if (typeof v === 'string' && v.startsWith('uploads/')) refs.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const col of ['artisanProfiles', 'privateArtisans', 'uploads', 'jobs', 'disputes', 'guaranteeClaims', 'materialsOrders', 'chatMessages', 'users']) {
    try { const snap = await fb.db.collection(col).get(); snap.docs.forEach((d) => walk(d.data())); } catch { /* collection may not exist */ }
  }
  return refs;
}
(async () => {
  const refs = await referencedPaths();
  let orphans = 0; let bytes = 0;
  for (const kind of fs.existsSync(ROOT) ? fs.readdirSync(ROOT) : []) {
    const dir = path.join(ROOT, kind);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const name of fs.readdirSync(dir)) {
      const abs = path.join(dir, name);
      const st = fs.statSync(abs);
      const rel = `uploads/${kind}/${name}`;
      if (Date.now() - st.mtimeMs < MIN_AGE_MS || refs.has(rel)) continue;
      orphans += 1; bytes += st.size;
      console.log(`${APPLY ? 'DELETE' : 'ORPHAN'} ${rel} ${st.size} bytes`);
      if (APPLY) fs.unlinkSync(abs);
    }
  }
  console.log(`${orphans} orphan uploads, ${bytes} bytes${APPLY ? ' deleted' : ' (dry-run, use --apply to delete)'}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
