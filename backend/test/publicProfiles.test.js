process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const PublicProfiles = require('../src/services/publicProfiles');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-a1': { uid: 'a1' },
  'tok-a2': { uid: 'a2' },
  'tok-a3': { uid: 'a3' },
  'tok-a4': { uid: 'a4' },
};

let db; let server; let base;

const PRIVATE_STRINGS = [
  '+2348030000000', '08030000000', '0123456789', 'RCP_fake',
  '12 Secret Street', 'ada.secret@example.com', '12345678901',
];

function addArtisan(uid, overrides = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: uid.toUpperCase(), phone: '+2348030000000', email: 'ada.secret@example.com' });
  db.seed(`artisanProfiles/${uid}`, {
    uid,
    name: 'Adaeze Okafor', first_name: 'Adaeze', last_name: 'Okafor',
    trade: 'Plumbers', services: ['Leak repair', 'Drain unblocking'],
    tagline: 'Fast plumber, call 08030000000',
    bio: 'Ten years fixing leaks. WhatsApp +2348030000000 or ada.secret@example.com',
    experience_years: 10, hourly_rate: 5000,
    isVerified: true, verified: true, is_available: true, available: true,
    reputation_score: 4.5, completed_jobs: 20,
    location: { address: '12 Secret Street', area: 'Life Camp', city: 'Abuja', state: 'FCT' },
    location_details: { address: '12 Secret Street', area: 'Life Camp', city: 'Abuja', state: 'FCT' },
    catalogueOptIn: true, catalogueOptOutServiceIds: [],
    portfolioPhotos: ['https://images.example/work1.jpg'],
    createdAt: new Date('2025-01-15T10:00:00Z'),
    updatedAt: new Date('2026-12-20T10:00:00Z'),
    ...overrides,
  });
  db.seed(`privateArtisans/${uid}`, {
    uid, phone: '+2348030000000', nin: '12345678901',
    bankDetails: { accountNumber: '0123456789', bankCode: '001', recipientCode: 'RCP_fake', bankVerified: true },
    availabilitySchedule: {
      weekly: { 1: [{ start: '08:00', end: '17:00' }], 2: [{ start: '08:00', end: '17:00' }] },
      blockedDates: ['2026-12-25'],
    },
  });
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Chidi', email: 'client@example.com', phone: '+2348099999999' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  addArtisan('a1');
  addArtisan('a2', { name: 'Adaeze Okafor', first_name: 'Adaeze', last_name: 'Okafor' }); // same name+trade -> slug suffix
  addArtisan('a3', { name: 'Unverified Uche', isVerified: false, verified: false });
  addArtisan('a4', {
    name: 'Opted Out Ola', publicProfileOptOut: true, publicSlug: 'opted-out-ola-plumbing',
  });
  db.seed('artisanSlugs/opted-out-ola-plumbing', { artisanId: 'a4', slug: 'opted-out-ola-plumbing' });
  // Ratings + jobs for a1: avg (5+4+5)/3 = 4.7, 3 reviews.
  db.seed('ratings/job1', {
    ratingId: 'job1', jobId: 'job1', artisanId: 'a1', clientId: 'client1',
    score: 5, review: 'Great work! Reach me on 08030000000', createdAt: new Date('2026-12-01T10:00:00Z'),
  });
  db.seed('ratings/job2', {
    ratingId: 'job2', jobId: 'job2', artisanId: 'a1', clientId: 'client1',
    score: 4, review: 'Good.', createdAt: new Date('2026-11-01T10:00:00Z'),
  });
  db.seed('ratings/job3', {
    ratingId: 'job3', jobId: 'job3', artisanId: 'a1', clientId: 'client1',
    score: 5, review: '<script>alert(1)</script> Excellent', createdAt: new Date('2026-10-01T10:00:00Z'),
  });
  for (let i = 1; i <= 3; i++) {
    db.seed(`jobs/job${i}`, {
      clientId: 'client1', artisanId: 'a1', trade: 'Plumbing', status: 'completed',
      createdAt: new Date(`2026-0${i}-01T10:00:00Z`),
      artisanAcceptedAt: new Date(`2026-0${i}-01T10:30:00Z`),
    });
  }
  // Active catalogue service a1 accepts + inactive one that must stay hidden.
  db.seed('catalogueServices/leak-repair-visit', {
    slug: 'leak-repair-visit', title: 'Leak repair visit', trade: 'Plumbers',
    category: 'Plumbing', description: 'Find and fix one leak.',
    inclusions: ['Diagnosis'], exclusions: ['Parts'], basePriceKobo: 1_500_000,
    durationMinutes: 90, citiesServed: ['Abuja'], areasServed: [], addOns: [],
    active: true, sortOrder: 1,
  });
  db.seed('catalogueServices/secret-draft', {
    slug: 'secret-draft', title: 'Secret draft', trade: 'Plumbers',
    basePriceKobo: 100_000, durationMinutes: 60, citiesServed: ['Abuja'],
    addOns: [], active: false, sortOrder: 2, isExample: true,
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/public', require('../src/routes/public'));
  app.get('/sitemap.xml', async (req, res) => {
    res.setHeader('Content-Type', 'application/xml');
    res.send(await PublicProfiles.sitemapXml());
  });
  app.get('/robots.txt', (req, res) => res.send(PublicProfiles.robotsTxt()));
  app.get('/seo/artisan/:slug', async (req, res) => {
    const result = await PublicProfiles.renderArtisanHtml(req.params.slug);
    if (result.redirect) return res.redirect(result.status, result.redirect);
    return res.status(result.status).send(result.html);
  });
  app.get('/seo/services/:trade/:city', async (req, res) => {
    const result = await PublicProfiles.renderLandingHtml(req.params.trade, req.params.city);
    return res.status(result.status).send(result.html);
  });
  app.get('/seo/catalogue/:slug', async (req, res) => {
    const result = await PublicProfiles.renderCatalogueHtml(req.params.slug);
    return res.status(result.status).send(result.html);
  });
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details || undefined,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, token, body, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* html/xml */ }
  return { status: res.status, json, text, headers: res.headers };
}

function assertNoPrivate(text, label) {
  for (const secret of PRIVATE_STRINGS) {
    assert.ok(!text.includes(secret), `${label} leaked ${secret}`);
  }
}

test('slug generation is unique, stable, and profile is public with scrubbed data', async () => {
  const dir = await call('GET', '/api/public/artisans');
  assert.equal(dir.status, 200, dir.text);
  const slugs = dir.json.data.artisans.map((a) => a.slug).sort();
  assert.deepEqual(slugs, ['adaeze-okafor-plumbing', 'adaeze-okafor-plumbing-2']);
  assertNoPrivate(dir.text, 'directory');

  const res = await call('GET', '/api/public/artisans/adaeze-okafor-plumbing?preview=1');
  assert.equal(res.status, 200, res.text);
  const p = res.json.data.profile;
  assert.equal(p.name, 'Adaeze Okafor');
  assert.equal(p.city, 'Abuja');
  assert.deepEqual(p.service_areas, ['Life Camp']);
  assert.equal(p.verified, true);
  assert.equal(p.rating, 4.7);
  assert.equal(p.review_count, 3);
  assert.equal(p.completed_jobs, 20);
  assert.equal(p.reviews.length, 3);
  assert.equal(p.reviews[0].client_first_name, 'Chidi');
  assert.equal(p.reviews[0].trade, 'Plumbing');
  assert.ok(p.response_time && p.response_time.median_minutes === 30);
  assert.deepEqual(p.availability.days, ['Monday', 'Tuesday']);
  assert.ok(!JSON.stringify(p.availability).includes('2026-12-25'), 'blocked dates leaked');
  assert.deepEqual(p.catalogue_services.map((s) => s.slug), ['leak-repair-visit']);
  assert.equal(p.portfolio.length, 1);
  assert.equal(p.canonical_url, 'https://artiva.example/artisan/adaeze-okafor-plumbing');
  assertNoPrivate(res.text, 'profile');

  // Stable: second directory load keeps the same slugs.
  const dir2 = await call('GET', '/api/public/artisans?trade=plumbing&city=abuja');
  assert.equal(dir2.json.data.total, 2);
  assert.deepEqual(dir2.json.data.artisans.map((a) => a.slug).sort(), slugs);
});

test('unverified, opted-out and unknown profiles are indistinguishable 404s', async () => {
  const unknown = await call('GET', '/api/public/artisans/no-such-person');
  const optedOut = await call('GET', '/api/public/artisans/opted-out-ola-plumbing');
  // a3 is unverified: even after slug generation it stays 404.
  const slug3 = await PublicProfiles.ensureSlug('a3');
  const unverified = await call('GET', `/api/public/artisans/${slug3}`);
  for (const res of [unknown, optedOut, unverified]) {
    assert.equal(res.status, 404);
    assert.equal(res.json.code, 'PROFILE_NOT_FOUND');
    assert.equal(res.json.error, unknown.json.error);
  }
  const dir = await call('GET', '/api/public/artisans');
  assert.ok(!dir.text.includes('Unverified'));
  assert.ok(!dir.text.includes('Opted Out'));
});

test('slug change redirects the old slug and rejects taken/reserved slugs', async () => {
  const taken = await call('PATCH', '/api/public/me', 'tok-a2', { slug: 'adaeze-okafor-plumbing' });
  assert.equal(taken.status, 409);
  assert.equal(taken.json.code, 'SLUG_TAKEN');
  const reserved = await call('PATCH', '/api/public/me', 'tok-a2', { slug: 'admin' });
  assert.equal(reserved.status, 400);

  const changed = await call('PATCH', '/api/public/me', 'tok-a1', { slug: 'ada-plumber-abuja' });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.json.data.profile.slug, 'ada-plumber-abuja');

  const old = await call('GET', '/api/public/artisans/adaeze-okafor-plumbing');
  assert.equal(old.status, 301);
  assert.equal(old.headers.get('location'), '/api/public/artisans/ada-plumber-abuja');
  const seoOld = await call('GET', '/seo/artisan/adaeze-okafor-plumbing');
  assert.equal(seoOld.status, 301);
  assert.equal(seoOld.headers.get('location'), '/artisan/ada-plumber-abuja');

  const fresh = await call('GET', '/api/public/artisans/ada-plumber-abuja?preview=1');
  assert.equal(fresh.status, 200);
  assert.equal(fresh.json.data.profile.slug, 'ada-plumber-abuja');
});

test('opt-out toggle hides and restores the profile; editor shows stats', async () => {
  const off = await call('PATCH', '/api/public/me', 'tok-a2', { public_opt_out: true });
  assert.equal(off.status, 200);
  assert.equal(off.json.data.profile.is_public, false);
  const hidden = await call('GET', '/api/public/artisans/adaeze-okafor-plumbing-2');
  assert.equal(hidden.status, 404);
  const on = await call('PATCH', '/api/public/me', 'tok-a2', { public_opt_out: false });
  assert.equal(on.json.data.profile.is_public, true);
  const back = await call('GET', '/api/public/artisans/adaeze-okafor-plumbing-2?preview=1');
  assert.equal(back.status, 200);

  const anon = await call('GET', '/api/public/me');
  assert.equal(anon.status, 401);
});

test('view counting dedupes per visitor per day and skips the owner', async () => {
  const headers = { 'User-Agent': 'TestBrowser/1.0' };
  const first = await call('GET', '/api/public/artisans/ada-plumber-abuja', null, undefined, headers);
  assert.equal(first.json.data.view_counted, true);
  const again = await call('GET', '/api/public/artisans/ada-plumber-abuja', null, undefined, headers);
  assert.equal(again.json.data.view_counted, false);
  const otherVisitor = await call('GET', '/api/public/artisans/ada-plumber-abuja', null, undefined, { 'User-Agent': 'Other/2.0' });
  assert.equal(otherVisitor.json.data.view_counted, true);
  const owner = await call('GET', '/api/public/artisans/ada-plumber-abuja', 'tok-a1', undefined, { 'User-Agent': 'Owner/3.0' });
  assert.equal(owner.json.data.view_counted, false);

  const me = await call('GET', '/api/public/me', 'tok-a1');
  assert.equal(me.json.data.profile.stats.views, 2);
  // Dedupe store holds hashes only.
  for (const [path, data] of db.store.entries()) {
    if (path.startsWith('profileViewDedupe/')) {
      assert.ok(!JSON.stringify(data).includes('TestBrowser'));
      assert.ok(!JSON.stringify(data).includes('127.0.0.1'));
    }
  }
});

test('direct booking from profile: matched, attributed, guarded', async () => {
  const booked = await call('POST', '/api/public/artisans/ada-plumber-abuja/book', 'tok-client', {
    description: 'Kitchen sink is leaking under the cabinet.',
    budget: 25000,
    location: 'Life Camp, Abuja',
  });
  assert.equal(booked.status, 201, booked.text);
  assert.equal(booked.json.data.status, 'matched');
  assert.equal(booked.json.data.artisan_id, 'a1');
  assert.equal(booked.json.data.source, 'public_profile');
  assert.equal(booked.json.data.source_artisan_slug, 'ada-plumber-abuja');
  const job = db.get(`jobs/${booked.json.data.job_id}`);
  assert.equal(job.locked_job_value, 25000);
  assert.equal(job.escrowStatus, 'unfunded');
  assert.equal(db.get(`matches/${booked.json.data.job_id}_a1`).status, 'accepted');

  const me = await call('GET', '/api/public/me', 'tok-a1');
  assert.equal(me.json.data.profile.stats.bookings_from_profile, 1);

  const self = await call('POST', '/api/public/artisans/ada-plumber-abuja/book', 'tok-a1', {
    description: 'x', budget: 1000, location: 'Life Camp',
  });
  assert.equal(self.status, 400);
  assert.equal(self.json.code, 'SELF_BOOKING');

  const anon = await call('POST', '/api/public/artisans/ada-plumber-abuja/book', null, {
    description: 'x', budget: 1000, location: 'Life Camp',
  });
  assert.equal(anon.status, 401);

  const noBudget = await call('POST', '/api/public/artisans/ada-plumber-abuja/book', 'tok-client', {
    description: 'x', location: 'Life Camp',
  });
  assert.equal(noBudget.status, 400);

  // Unavailable artisan: honest 409, not a silent match.
  db.seed('artisanProfiles/a2', { ...db.get('artisanProfiles/a2'), is_available: false, available: false });
  const unavailable = await call('POST', '/api/public/artisans/adaeze-okafor-plumbing-2/book', 'tok-client', {
    description: 'Fix tap', budget: 10000, location: 'Life Camp',
  });
  assert.equal(unavailable.status, 409);
  assert.equal(unavailable.json.code, 'ARTISAN_UNAVAILABLE');
  db.seed('artisanProfiles/a2', { ...db.get('artisanProfiles/a2'), is_available: true, available: true });

  // Opted-out profile cannot be booked (same 404 as unknown).
  const optedOut = await call('POST', '/api/public/artisans/opted-out-ola-plumbing/book', 'tok-client', {
    description: 'Fix tap', budget: 10000, location: 'Life Camp',
  });
  assert.equal(optedOut.status, 404);
});

test('landing data: artisans, catalogue, real stats; empty combo 404s', async () => {
  const res = await call('GET', '/api/public/services/plumbing/abuja');
  assert.equal(res.status, 200, res.text);
  const landing = res.json.data.landing;
  assert.equal(landing.stats.artisan_count, 2);
  assert.equal(landing.stats.catalogue_service_count, 1);
  assert.equal(landing.stats.price_from_kobo, 1_500_000);
  assert.equal(landing.stats.review_count, 3);
  assert.equal(landing.stats.average_rating, 4.7);
  assertNoPrivate(res.text, 'landing');

  const empty = await call('GET', '/api/public/services/plumbing/lagos');
  assert.equal(empty.status, 404);
});

test('SEO HTML: meta, OG, valid JSON-LD, XSS escaped, no private data', async () => {
  const res = await call('GET', '/seo/artisan/ada-plumber-abuja');
  assert.equal(res.status, 200);
  assert.ok(res.text.includes('<link rel="canonical" href="https://artiva.example/artisan/ada-plumber-abuja">'));
  assert.ok(res.text.includes('property="og:title"'));
  assert.ok(res.text.includes('name="twitter:card"'));
  assert.ok(!res.text.includes('<script>alert(1)</script>'), 'review XSS not escaped');
  assertNoPrivate(res.text, 'seo artisan html');

  const match = /<script type="application\/ld\+json">(.+?)<\/script>/s.exec(res.text);
  assert.ok(match, 'JSON-LD present');
  const ld = JSON.parse(match[1]);
  assert.deepEqual(ld['@type'], ['Person', 'LocalBusiness']);
  assert.equal(ld.aggregateRating.ratingValue, 4.7);
  assert.equal(ld.aggregateRating.reviewCount, 3);
  assert.equal(ld.address.addressLocality, 'Abuja');
  assert.ok(!JSON.stringify(ld).includes('Secret Street'));

  // No reviews -> no AggregateRating (a2 has none).
  const noReviews = await call('GET', '/seo/artisan/adaeze-okafor-plumbing-2');
  assert.equal(noReviews.status, 200);
  assert.ok(!noReviews.text.includes('aggregateRating'));

  const landing = await call('GET', '/seo/services/plumbing/abuja');
  assert.equal(landing.status, 200);
  assert.ok(landing.text.includes('ItemList'));
  assertNoPrivate(landing.text, 'seo landing html');

  const catalogue = await call('GET', '/seo/catalogue/leak-repair-visit');
  assert.equal(catalogue.status, 200);
  const catLd = JSON.parse(/<script type="application\/ld\+json">(.+?)<\/script>/s.exec(catalogue.text)[1]);
  assert.equal(catLd['@type'], 'Service');
  assert.equal(catLd.offers.price, 15000);
  assert.equal(catLd.offers.priceCurrency, 'NGN');

  const draft = await call('GET', '/seo/catalogue/secret-draft');
  assert.equal(draft.status, 404);
  const missing = await call('GET', '/seo/artisan/no-such-person');
  assert.equal(missing.status, 404);
});

test('sitemap and robots: canonical URLs, public only', async () => {
  const sitemap = await call('GET', '/sitemap.xml');
  assert.equal(sitemap.status, 200);
  assert.ok(sitemap.text.includes('<loc>https://artiva.example/</loc>'));
  assert.ok(sitemap.text.includes('<loc>https://artiva.example/artisan/ada-plumber-abuja</loc>'));
  assert.ok(sitemap.text.includes('<loc>https://artiva.example/services/plumbing/abuja</loc>'));
  assert.ok(sitemap.text.includes('<loc>https://artiva.example/catalogue/leak-repair-visit</loc>'));
  assert.ok(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(sitemap.text), 'lastmod present');
  assert.ok(!sitemap.text.includes('opted-out-ola'));
  assert.ok(!sitemap.text.includes('secret-draft'));
  assertNoPrivate(sitemap.text, 'sitemap');

  const robots = await call('GET', '/robots.txt');
  assert.ok(robots.text.includes('Disallow: /api/'));
  assert.ok(robots.text.includes('Sitemap: https://artiva.example/sitemap.xml'));
});

test('portfolio: reorder/delete own only, public serve gated by visibility', async () => {
  // a1 has one external photo; add two stored paths directly (upload is
  // exercised via multipart in other suites; here we test management).
  db.seed('artisanProfiles/a1', {
    ...db.get('artisanProfiles/a1'),
    portfolioPhotos: [
      'https://images.example/one.jpg',
      'https://images.example/two.jpg',
      'https://images.example/three.jpg',
    ],
  });
  const reordered = await call('PATCH', '/api/public/me/portfolio/order', 'tok-a1', { order: [2, 0, 1] });
  assert.equal(reordered.status, 200, reordered.text);
  assert.deepEqual(
    db.get('artisanProfiles/a1').portfolioPhotos,
    ['https://images.example/three.jpg', 'https://images.example/one.jpg', 'https://images.example/two.jpg'],
  );
  const badOrder = await call('PATCH', '/api/public/me/portfolio/order', 'tok-a1', { order: [0, 0, 1] });
  assert.equal(badOrder.status, 400);

  const removed = await call('DELETE', '/api/public/me/portfolio/0', 'tok-a1');
  assert.equal(removed.status, 200);
  assert.equal(db.get('artisanProfiles/a1').portfolioPhotos.length, 2);

  // Public portfolio index redirects to the external image.
  const served = await call('GET', '/api/public/artisans/ada-plumber-abuja/portfolio/0');
  assert.equal(served.status, 302);
  assert.equal(served.headers.get('location'), 'https://images.example/one.jpg');

  // Opted-out artisan's portfolio is not public.
  const hidden = await call('GET', '/api/public/artisans/opted-out-ola-plumbing/portfolio/0');
  assert.equal(hidden.status, 404);

  // Another artisan cannot manage a1's portfolio (own-only by construction:
  // the endpoint always acts on the caller's profile).
  const other = await call('DELETE', '/api/public/me/portfolio/0', 'tok-a2');
  assert.equal(other.status, 200); // deletes a2's OWN photo, never a1's
  assert.equal(db.get('artisanProfiles/a1').portfolioPhotos.length, 2);
});

test('admin can edit slug/opt-out; non-admin cannot', async () => {
  const denied = await call('PATCH', '/api/public/admin/artisans/a2', 'tok-client', { slug: 'hacked-slug' });
  assert.equal(denied.status, 403);
  const ok = await call('PATCH', '/api/public/admin/artisans/a2', 'tok-admin', { slug: 'adaeze-plumbing-abuja' });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.data.profile.slug, 'adaeze-plumbing-abuja');
  const old = await call('GET', '/api/public/artisans/adaeze-okafor-plumbing-2');
  assert.equal(old.status, 301);
});

test('catalogue booking from a profile carries attribution', async () => {
  const Catalogue = require('../src/services/catalogue');
  const result = await Catalogue.bookService('leak-repair-visit', 'client1', {
    location: 'Life Camp, Abuja', city: 'Abuja',
    source: 'public_profile', source_artisan_id: 'a1', source_artisan_slug: 'ada-plumber-abuja',
  });
  const job = db.get(`jobs/${result.job.job_id}`);
  assert.equal(job.source, 'public_profile');
  assert.equal(job.sourceArtisanId, 'a1');
  assert.equal(job.sourceArtisanSlug, 'ada-plumber-abuja');
  assert.equal(result.job.source, 'public_profile');
  // A bogus source value is not recorded.
  const plain = await Catalogue.bookService('leak-repair-visit', 'client1', {
    location: 'Life Camp, Abuja', city: 'Abuja', source: 'hacked',
  });
  assert.equal(db.get(`jobs/${plain.job.job_id}`).source, null);
});
