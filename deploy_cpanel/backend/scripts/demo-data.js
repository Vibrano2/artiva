#!/usr/bin/env node
/**
 * Demo artisans + demo materials suppliers (owner testing only).
 * See docs/DEMO_DATA.md.
 *
 *   node scripts/demo-data.js seed     create/refresh demo data (idempotent)
 *   node scripts/demo-data.js remove   delete demo data, restore example supplier
 *
 * Every seeded document carries isDemo: true. Demo profiles are labelled
 * DEMO in the UI, never verified, with no ratings/reviews/contact details.
 * A backup of the affected collections is written to ~/backups (mode 600)
 * before any change. Credentials: same as the backend
 * (FIREBASE_SERVICE_ACCOUNT_PATH / GOOGLE_APPLICATION_CREDENTIALS, or a
 * serviceAccountKey.json next to the backend when run on cPanel).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.NODE_ENV = process.env.NODE_ENV || 'production';
if (!process.env.FIREBASE_SERVICE_ACCOUNT_PATH && !process.env.GOOGLE_APPLICATION_CREDENTIALS
  && !process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
  const candidates = [
    path.join(__dirname, '..', 'serviceAccountKey.json'),
    path.join(os.homedir(), 'api.myartiva.app', 'serviceAccountKey.json'),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) process.env.FIREBASE_SERVICE_ACCOUNT_PATH = found;
}
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const fb = require('../src/config/firebase');

const ACTOR = 'owner-directive-2026-12-28-demo';
const now = () => fb.FieldValue.serverTimestamp();

const DEMO_ARTISANS = [
  { id: 'demo-artisan-plumber', slug: 'demo-plumber', label: 'Plumber', trade: 'Plumbers', services: ['Leak repair', 'Drain unblocking', 'Water heater installation'] },
  { id: 'demo-artisan-electrician', slug: 'demo-electrician', label: 'Electrician', trade: 'Electricians', services: ['Electrical fault diagnosis', 'Ceiling fan installation', 'Inverter system check'] },
  { id: 'demo-artisan-ac-tech', slug: 'demo-ac-tech', label: 'AC Tech', trade: 'AC technicians', services: ['AC servicing'] },
  { id: 'demo-artisan-painter', slug: 'demo-painter', label: 'Painter', trade: 'Painters', services: ['Interior painting'] },
  { id: 'demo-artisan-welder', slug: 'demo-welder', label: 'Welder', trade: 'Welders', services: ['Gate welding repair'] },
  { id: 'demo-artisan-cleaner', slug: 'demo-cleaner', label: 'Cleaner', trade: 'Home cleaners', services: ['Deep cleaning', 'Regular house cleaning'] },
];

const DEMO_SUPPLIERS = [
  { id: 'demo-supplier-building', name: 'DEMO Supplier: Building Materials', items: ['Cement (50kg bag)', 'Floor tiles (per sqm)', 'Roofing sheet (per sheet)'] },
  { id: 'demo-supplier-plumbing-electrical', name: 'DEMO Supplier: Plumbing and Electrical', items: ['PVC pipe 110mm (length)', 'Tap mixer (basin)', 'Copper cable 2.5mm (coil)'] },
  { id: 'demo-supplier-paint-wood', name: 'DEMO Supplier: Paint and Wood', items: ['Emulsion paint (20L bucket)', 'Plywood sheet 4x8'] },
];

function serialize(value) {
  if (value && typeof value.toDate === 'function') return { __ts: value.toDate().toISOString() };
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, serialize(v)]));
  }
  return value;
}

async function backup(label) {
  const dir = path.join(os.homedir(), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(dir, `artiva-demo-${label}-${stamp}.json`);
  const data = {};
  for (const name of ['artisanProfiles', 'artisanSlugs', 'materialSuppliers', 'materialItems']) {
    const snap = await fb.db.collection(name).limit(1000).get();
    data[name] = snap.docs.map((d) => ({ id: d.id, data: serialize(d.data()) }));
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  console.log(`backup: ${file} (${Object.entries(data).map(([k, v]) => `${k}=${v.length}`).join(' ')})`);
  return file;
}

async function seed() {
  await backup('pre-seed');
  for (const a of DEMO_ARTISANS) {
    await fb.db.collection('artisanProfiles').doc(a.id).set({
      name: `Demo Artisan: ${a.label}`,
      first_name: 'Demo',
      last_name: `Artisan: ${a.label}`,
      trade: a.trade,
      services: a.services,
      skills: a.services,
      tagline: 'Demo profile for testing only. Not a real artisan.',
      bio: 'This is a DEMO artisan profile created so the owner can test booking, escrow checkout and materials ordering end to end. It is not a real person and no work will be done.',
      city: 'Abuja',
      serviceAreas: ['Life Camp'],
      location: { area: 'Life Camp', city: 'Abuja' },
      location_details: { area: 'Life Camp', city: 'Abuja' },
      isDemo: true,
      is_demo: true,
      isVerified: false,
      verified: false,
      verificationStatus: 'demo',
      is_available: true,
      available: true,
      catalogueOptIn: true,
      catalogueOptOutServiceIds: [],
      publicSlug: a.slug,
      publicProfileOptOut: false,
      reputation_score: 0,
      completed_jobs: 0,
      experience_years: 0,
      hourly_rate: 0,
      work_photos: [],
      avatar_url: null,
      createdBy: ACTOR,
      updatedBy: ACTOR,
      createdAt: now(),
      updatedAt: now(),
    }, { merge: true });
    await fb.db.collection('artisanSlugs').doc(a.slug)
      .set({ artisanId: a.id, slug: a.slug, isDemo: true, createdAt: now() }, { merge: true });
    console.log(`artisan: ${a.id} (${a.trade})`);
  }
  for (const s of DEMO_SUPPLIERS) {
    await fb.db.collection('materialSuppliers').doc(s.id).set({
      name: s.name,
      city: 'Abuja',
      areas: ['Life Camp'],
      contact: { contactName: '', phone: '', email: '', address: '' },
      notes: 'DEMO supplier for owner testing only. Not a real supplier, no delivery will happen.',
      active: true,
      isExample: true,
      isDemo: true,
      createdBy: ACTOR,
      updatedBy: ACTOR,
      createdAt: now(),
      updatedAt: now(),
    }, { merge: true });
    console.log(`supplier: ${s.id}`);
  }
  const itemsSnap = await fb.db.collection('materialItems').limit(500).get();
  let reassigned = 0;
  for (const doc of itemsSnap.docs) {
    const item = doc.data();
    const supplier = DEMO_SUPPLIERS.find((s) => s.items.includes(item.name));
    if (!supplier) continue;
    await doc.ref.update({
      supplierId: supplier.id,
      isDemo: true,
      isExample: true,
      stockStatus: 'unknown',
      active: true,
      updatedBy: ACTOR,
      updatedAt: now(),
    });
    reassigned += 1;
    console.log(`item: ${item.name} -> ${supplier.id}`);
  }
  const exampleRef = fb.db.collection('materialSuppliers').doc('example-building-supplies');
  const exampleSnap = await exampleRef.get();
  if (exampleSnap.exists) {
    await exampleRef.update({ active: false, updatedBy: ACTOR, updatedAt: now() });
    console.log('example supplier deactivated (items moved to demo suppliers)');
  }
  console.log(`seed done: ${DEMO_ARTISANS.length} demo artisans, ${DEMO_SUPPLIERS.length} demo suppliers, ${reassigned} items reassigned`);
}

async function remove() {
  await backup('pre-remove');
  for (const a of DEMO_ARTISANS) {
    await fb.db.collection('artisanProfiles').doc(a.id).delete();
    await fb.db.collection('artisanSlugs').doc(a.slug).delete();
    console.log(`deleted artisan ${a.id}`);
  }
  const itemsSnap = await fb.db.collection('materialItems').limit(500).get();
  let restored = 0;
  for (const doc of itemsSnap.docs) {
    const item = doc.data();
    if (item.isDemo === true || DEMO_SUPPLIERS.some((s) => s.id === item.supplierId)) {
      await doc.ref.update({
        supplierId: 'example-building-supplies',
        isDemo: false,
        updatedBy: ACTOR,
        updatedAt: now(),
      });
      restored += 1;
    }
  }
  for (const s of DEMO_SUPPLIERS) {
    await fb.db.collection('materialSuppliers').doc(s.id).delete();
    console.log(`deleted supplier ${s.id}`);
  }
  const exampleRef = fb.db.collection('materialSuppliers').doc('example-building-supplies');
  const exampleSnap = await exampleRef.get();
  if (exampleSnap.exists) {
    await exampleRef.update({ active: true, updatedBy: ACTOR, updatedAt: now() });
    console.log('example supplier reactivated');
  }
  console.log(`remove done: ${restored} items restored to example supplier`);
}

(async () => {
  const cmd = process.argv[2];
  if (cmd === 'seed') await seed();
  else if (cmd === 'remove') await remove();
  else {
    console.error('usage: node scripts/demo-data.js seed|remove');
    process.exit(2);
  }
  process.exit(0);
})().catch((err) => {
  console.error('FAILED', err.message);
  process.exit(1);
});
