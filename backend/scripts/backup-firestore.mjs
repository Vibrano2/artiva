#!/usr/bin/env node
/**
 * Encrypted Firestore backup / restore (launch checklist item 10).
 *
 * Export: reads every top-level collection (plus subcollections with
 * --subcollections) through the Firebase Admin SDK and writes ONE
 * AES-256-GCM encrypted file. The key comes from BACKUP_ENCRYPTION_KEY
 * (base64-encoded 32 bytes; generate with:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 * and store it OUTSIDE the server, e.g. in a password manager — a backup
 * whose key lives next to it is not a backup).
 *
 * Usage:
 *   node scripts/backup-firestore.mjs --dry-run
 *       Plan only: lists collections + document counts when credentials
 *       are available; writes nothing. Safe anywhere.
 *   BACKUP_ENCRYPTION_KEY=... node scripts/backup-firestore.mjs --out backup-2026-12-24.enc
 *       Real export. Refuses to run without the key (no plaintext dumps).
 *   BACKUP_ENCRYPTION_KEY=... node scripts/backup-firestore.mjs --restore backup.enc --confirm
 *       Decrypts and writes documents back (merge-set per document).
 *       Refuses without --confirm. Test restores against a staging
 *       Firebase project first — see docs/LAUNCH_SECURITY.md.
 *
 * Credentials: same as the backend (FIREBASE_SERVICE_ACCOUNT_KEY JSON or
 * FIREBASE_SERVICE_ACCOUNT_PATH / GOOGLE_APPLICATION_CREDENTIALS).
 * Uploads under backend/uploads/ are NOT covered; back those up with the
 * cPanel file backup / rsync separately.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MAGIC = 'ARTIVA-BACKUP-1';
const TYPE_KEY = '__artivaBackupType';

/**
 * Firestore values JSON cannot represent (Timestamp, GeoPoint, Bytes,
 * DocumentReference) are type-tagged on export and revived on restore.
 * Without this, JSON.stringify turns a Timestamp into a plain
 * {_seconds,_nanoseconds} map and restore corrupts every date field.
 */
export function encodeValue(value) {
  if (value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) return value.map(encodeValue);
  if (Buffer.isBuffer(value)) {
    return { [TYPE_KEY]: 'bytes', base64: value.toString('base64') };
  }
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function'
      && Number.isInteger(value.seconds ?? value._seconds)) {
      return {
        [TYPE_KEY]: 'timestamp',
        seconds: value.seconds ?? value._seconds,
        nanoseconds: value.nanoseconds ?? value._nanoseconds ?? 0,
      };
    }
    if (typeof value.latitude === 'number' && typeof value.longitude === 'number'
      && Object.keys(value).length <= 2) {
      return { [TYPE_KEY]: 'geopoint', latitude: value.latitude, longitude: value.longitude };
    }
    if (typeof value.path === 'string' && value.firestore && value.id) {
      return { [TYPE_KEY]: 'reference', path: value.path };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = encodeValue(v);
    return out;
  }
  return value;
}

/** Revive tagged values; also repairs legacy {_seconds,_nanoseconds} maps. */
export function decodeValue(value, firestore) {
  if (Array.isArray(value)) return value.map((v) => decodeValue(v, firestore));
  if (value && typeof value === 'object') {
    const type = value[TYPE_KEY];
    if (type === 'timestamp') {
      return new firestore.Timestamp(value.seconds, value.nanoseconds || 0);
    }
    if (type === 'geopoint') return new firestore.GeoPoint(value.latitude, value.longitude);
    if (type === 'bytes') return Buffer.from(value.base64, 'base64');
    if (type === 'reference') return firestore.doc(value.path);
    const keys = Object.keys(value);
    if (keys.length === 2 && Number.isInteger(value._seconds)
      && Number.isInteger(value._nanoseconds)) {
      return new firestore.Timestamp(value._seconds, value._nanoseconds);
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = decodeValue(v, firestore);
    return out;
  }
  return value;
}

export function loadKey(env = process.env) {
  const raw = env.BACKUP_ENCRYPTION_KEY || '';
  if (!raw) return null;
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error('BACKUP_ENCRYPTION_KEY must be base64-encoded 32 bytes (AES-256).');
  }
  return key;
}

/** Encrypt a JSON-serializable payload -> Buffer (magic|iv|tag|ciphertext). */
export function encryptPayload(payload, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), 'utf8'), cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from(`${MAGIC}\n`), iv, tag, ciphertext]);
}

/** Decrypt a Buffer produced by encryptPayload. Throws on tamper/wrong key. */
export function decryptPayload(buffer, key) {
  const header = Buffer.from(`${MAGIC}\n`);
  if (!buffer.subarray(0, header.length).equals(header)) {
    throw new Error('Not an Artiva backup file (bad header).');
  }
  const iv = buffer.subarray(header.length, header.length + 12);
  const tag = buffer.subarray(header.length + 12, header.length + 28);
  const ciphertext = buffer.subarray(header.length + 28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}

async function initDb() {
  const { default: admin } = await import('firebase-admin');
  if (!admin.apps.length) {
    let credentials = null;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      credentials = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
    } else {
      const p = process.env.FIREBASE_SERVICE_ACCOUNT_PATH
        || process.env.GOOGLE_APPLICATION_CREDENTIALS;
      if (p) credentials = JSON.parse(readFileSync(p, 'utf8'));
    }
    if (!credentials) return null;
    admin.initializeApp({
      credential: admin.credential.cert(credentials),
      projectId: credentials.project_id || process.env.FIREBASE_PROJECT_ID,
    });
  }
  return admin.firestore();
}

async function exportCollection(db, collectionRef, includeSubcollections, out) {
  const snap = await collectionRef.get();
  for (const doc of snap.docs) {
    out[doc.ref.path] = encodeValue(doc.data());
    if (includeSubcollections) {
      for (const sub of await doc.ref.listCollections()) {
        await exportCollection(db, sub, true, out);
      }
    }
  }
  return snap.size;
}

async function main(argv) {
  const args = new Set(argv);
  const outIndex = argv.indexOf('--out');
  const restoreIndex = argv.indexOf('--restore');
  const dryRun = args.has('--dry-run');
  const includeSubcollections = args.has('--subcollections');

  if (restoreIndex >= 0) {
    const file = argv[restoreIndex + 1];
    if (!file) throw new Error('--restore needs a file path.');
    const key = loadKey();
    if (!key) throw new Error('Refusing to restore: BACKUP_ENCRYPTION_KEY is not set.');
    const payload = decryptPayload(readFileSync(file), key);
    const paths = Object.keys(payload.documents || {});
    console.log(`Backup from ${payload.exportedAt} (project ${payload.projectId}): ${paths.length} documents.`);
    if (!args.has('--confirm')) {
      console.log('Dry check only. Re-run with --confirm to write these documents back.');
      return;
    }
    const db = await initDb();
    if (!db) throw new Error('Firebase credentials not configured; cannot restore.');
    const targetProject = process.env.FIREBASE_PROJECT_ID || null;
    if (payload.projectId && targetProject && payload.projectId !== targetProject
      && !args.has('--allow-project-mismatch')) {
      throw new Error(`Backup project ${payload.projectId} does not match target ${targetProject}. `
        + 'Re-run with --allow-project-mismatch only for a deliberate staging restore.');
    }
    const { default: admin } = await import('firebase-admin');
    const firestoreTypes = {
      Timestamp: admin.firestore.Timestamp,
      GeoPoint: admin.firestore.GeoPoint,
      doc: (p) => db.doc(p),
    };
    let batch = db.batch(); let pending = 0; let written = 0;
    for (const path of paths) {
      batch.set(db.doc(path), decodeValue(payload.documents[path], firestoreTypes), { merge: true });
      pending += 1; written += 1;
      if (pending >= 400) { await batch.commit(); batch = db.batch(); pending = 0; }
    }
    if (pending) await batch.commit();
    console.log(`Restored ${written} documents.`);
    return;
  }

  const db = await initDb();
  if (dryRun) {
    if (!db) {
      console.log('DRY RUN: Firebase credentials not configured here, so no live counts.');
      console.log('Plan: list all top-level collections, export every document'
        + `${includeSubcollections ? ' including subcollections' : ''}, `
        + 'AES-256-GCM encrypt with BACKUP_ENCRYPTION_KEY, write one .enc file. Nothing written.');
      return;
    }
    for (const collection of await db.listCollections()) {
      const snap = await collection.count().get();
      console.log(`DRY RUN: ${collection.id}: ${snap.data().count} documents`);
    }
    console.log('DRY RUN complete: nothing written.');
    return;
  }

  const key = loadKey();
  if (!key) {
    throw new Error('Refusing to export: BACKUP_ENCRYPTION_KEY is not set (no plaintext backups). Use --dry-run to preview.');
  }
  if (!db) throw new Error('Firebase credentials not configured; cannot export.');
  const out = outIndex >= 0 ? argv[outIndex + 1]
    : `artiva-backup-${new Date().toISOString().slice(0, 10)}.enc`;
  const documents = {};
  for (const collection of await db.listCollections()) {
    const count = await exportCollection(db, collection, includeSubcollections, documents);
    console.log(`${collection.id}: ${count} documents`);
  }
  const payload = {
    exportedAt: new Date().toISOString(),
    projectId: process.env.FIREBASE_PROJECT_ID || null,
    subcollections: includeSubcollections,
    documents,
  };
  writeFileSync(out, encryptPayload(payload, key), { mode: 0o600 });
  console.log(`Wrote encrypted backup: ${out} (${Object.keys(documents).length} documents).`);
  console.log('Move it off-server and verify the key is stored separately.');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(`backup-firestore: ${err.message}`);
    process.exit(2);
  });
}
