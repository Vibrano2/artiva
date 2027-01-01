process.env.NODE_ENV = 'test';
process.env.ADMIN_UID = 'admin1';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const USERS = {
  'tok-a1': { uid: 'a1' }, 'tok-a2': { uid: 'a2' }, 'tok-client': { uid: 'client1' },
};
let db; let server; let base;
function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  db.seed('users/a1', { uid: 'a1', role: 'artisan', phone_number: '+2348000000001' });
  db.seed('artisanProfiles/a1', {
    uid: 'a1', name: 'A1', trade: 'Plumbers', isVerified: true, profileViews: 12,
    location: { city: 'Abuja', area: 'Life Camp' }, idDocumentPath: 'uploads/id-documents/x.pdf',
    portfolioPhotos: [{ path: 'uploads/artisan-photos/a.jpg' }], blockedDates: ['2027-02-01'],
  });
  db.seed('artisanProfiles/a2', { uid: 'a2', name: 'Demo', trade: 'Plumbers', isDemo: true });
  const t = new Date('2027-02-01T09:00:00Z');
  db.seed('jobs/j1', { clientId: 'client1', artisanId: 'a1', title: 'Leak', status: 'completed', artisanServiceId: 'svc1', createdAt: new Date() });
  db.seed('jobs/j2', { clientId: 'client1', artisanId: 'a1', title: 'Tap', status: 'matched', scheduledAt: t.toISOString(), durationMinutes: 120, createdAt: new Date(),
    progressEvidence: [{ id: 'ev_1', path: 'uploads/progress-evidence/abcdef0123456789.jpg', uid: 'a1', stage: 'before', caption: 'Before', createdAt: t.toISOString() },
      { id: 'ev_2', path: 'uploads/progress-evidence/abcdef0123456780.jpg', uid: 'client1', stage: 'after', caption: 'After', createdAt: t.toISOString() }] });
  db.seed('jobs/j3', { clientId: 'client1', artisanId: 'a1', title: 'Pipe', status: 'matched', scheduledAt: new Date(t.getTime() + 3600000).toISOString(), durationMinutes: 120, createdAt: new Date() });
  db.seed('quotes/j1_a1', { jobId: 'j1', artisanId: 'a1', status: 'accepted' });
  db.seed('quotes/j9_a1', { jobId: 'j9', artisanId: 'a1', status: 'declined' });
  db.seed('ratings/r1', { artisanId: 'a1', score: 5, review: 'Great' });
  db.seed('ratings/r2', { artisanId: 'a1', score: 3, review: 'Ok' });
  db.seed('artisanServices/svc1', { artisanId: 'a1', title: 'Leak repair', status: 'approved', priceKobo: 1500000 });
  db.seed('payments/p1', { jobId: 'j2', artisanId: 'a1', escrowStatus: 'HELD', artisanLabor: 9000 });
  db.seed('payments/p2', { jobId: 'j1', artisanId: 'a1', escrowStatus: 'RELEASED', artisanNetLabor: 8100 });
  db.seed('walletLedger/tx1', { uid: 'a1', type: 'credit', amountKobo: 500000, status: 'completed', createdAt: new Date() });
  db.seed('walletWithdrawals/wd1', { uid: 'a1', amountKobo: 200000, status: 'pending', bankName: 'Test Bank', accountNumberLast4: '1234', createdAt: new Date() });
}
before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/wallet', require('../src/routes/wallet'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ success: false, error: err.message, code: err.code }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
async function call(method, p, token, body) {
  const res = await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
test('performance counts real records, no invented rates', async () => {
  const r = await call('GET', '/api/artisans/me/performance', 'tok-a1');
  assert.equal(r.status, 200);
  const p = r.json.data.performance;
  assert.equal(p.jobs.completed, 1); assert.equal(p.jobs.active, 2);
  assert.equal(p.quotes.win_rate_percent, 50);
  assert.equal(p.reviews.average, 4); assert.equal(p.profile_views, 12);
  assert.equal(p.money.held_kobo, 900000); assert.equal(p.money.released_kobo, 810000);
  assert.equal(p.services[0].bookings, 1);
  const demo = await call('GET', '/api/artisans/me/performance', 'tok-a2');
  assert.equal(demo.json.data.performance.is_demo, true);
  assert.equal(demo.json.data.performance.quotes.win_rate_percent, null);
});
test('onboarding checklist reflects real state', async () => {
  const r = await call('GET', '/api/artisans/me/onboarding', 'tok-a1');
  assert.equal(r.status, 200);
  assert.equal(r.json.data.onboarding.can_receive_jobs, true);
  assert.equal(r.json.data.onboarding.id_uploaded, true);
  assert.ok(!JSON.stringify(r.json).includes('uploads/'));
});
test('calendar conflicts find overlap and blocked clash', async () => {
  const r = await call('GET', '/api/artisans/me/calendar-conflicts', 'tok-a1');
  assert.equal(r.status, 200);
  assert.equal(r.json.data.calendar.conflicts.length, 1);
  assert.equal(r.json.data.calendar.blocked_date_clashes.length, 2);
});
test('wallet detail is own-only', async () => {
  const own = await call('GET', '/api/wallet/me/transactions/tx1', 'tok-a1');
  assert.equal(own.status, 200); assert.equal(own.json.data.transaction.amount_kobo, 500000);
  const other = await call('GET', '/api/wallet/me/transactions/tx1', 'tok-a2');
  assert.equal(other.status, 404);
  const wd = await call('GET', '/api/wallet/me/withdrawals/wd1', 'tok-a1');
  assert.equal(wd.json.data.withdrawal.payouts_paused, true);
  assert.equal(wd.json.data.withdrawal.account_number_last4, '1234');
});
test('progress evidence delete uploader only', async () => {
  const notMine = await call('DELETE', '/api/jobs/j2/progress-evidence/ev_2', 'tok-a1');
  assert.equal(notMine.status, 403);
  const stranger = await call('DELETE', '/api/jobs/j2/progress-evidence/ev_1', 'tok-a2');
  assert.equal(stranger.status, 403);
  const ok = await call('DELETE', '/api/jobs/j2/progress-evidence/ev_1', 'tok-a1');
  assert.equal(ok.status, 200); assert.equal(ok.json.data.evidence.length, 1);
});
