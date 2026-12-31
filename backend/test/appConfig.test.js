process.env.NODE_ENV = 'test';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { appConfig } = require('../src/routes/app');
const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const PushService = require('../src/services/push');
const NotificationService = require('../src/services/notifications');

test('app config fails open: unset/invalid env forces nothing', () => {
  const c = appConfig({});
  assert.equal(c.min_version, '0.0.0');
  assert.equal(c.maintenance, false);
  assert.equal(c.latest_version, null);
  const bad = appConfig({
    APP_MIN_VERSION: 'banana', APP_MAINTENANCE: 'yes',
    APP_ANDROID_STORE_URL: 'javascript:alert(1)',
  });
  assert.equal(bad.min_version, '0.0.0');
  assert.equal(bad.maintenance, false);
  assert.equal(bad.android_store_url, null);
});

test('app config reads valid env', () => {
  const c = appConfig({
    APP_MIN_VERSION: '1.2.0', APP_LATEST_VERSION: '1.3.1',
    APP_MAINTENANCE: 'true', APP_MAINTENANCE_MESSAGE: 'Back soon',
    APP_ANDROID_STORE_URL: 'https://play.google.com/store/apps/details?id=app.myartiva.mobile',
  });
  assert.equal(c.min_version, '1.2.0');
  assert.equal(c.latest_version, '1.3.1');
  assert.equal(c.maintenance, true);
  assert.equal(c.message, 'Back soon');
  assert.match(c.android_store_url, /^https:\/\/play\.google\.com\//);
});

test('cPanel packaging never stages the placeholder .htaccess', async () => {
  const lib = await import('../../scripts/cpanel-package-lib.mjs');
  assert.equal(lib.backendFilter('/x/backend/.htaccess'), false);
  assert.equal(lib.backendFilter('/x/backend/server.js'), true);
  // A staged tree containing .htaccess must fail verification (the live
  // Passenger block is server-owned; overwriting it 503s the API).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'artiva-pkg-'));
  try {
    const src = path.join(tmp, 'backend');
    const staged = path.join(tmp, 'staged');
    fs.mkdirSync(path.join(staged, 'uploads'), { recursive: true });
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, '.htaccess'), 'PassengerAppRoot "/home/username/api"');
    fs.writeFileSync(path.join(src, 'server.js'), '// app');
    fs.writeFileSync(path.join(staged, 'server.js'), '// app');
    assert.deepEqual(lib.verifyStagedBackend(src, staged), []);
    fs.writeFileSync(path.join(staged, '.htaccess'), 'PassengerAppRoot "/home/username/api"');
    const problems = lib.verifyStagedBackend(src, staged);
    assert.ok(problems.some((p) => p.includes('.htaccess')), problems.join('; '));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('push preference: default on, explicit opt-out stops push mirror only', async () => {
  const db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth({}), FieldValue: FakeFieldValue });
  PushService._resetForTests();
  NotificationService._resetForTests();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });

  let prefs = await NotificationService.getPreferences('client1');
  assert.equal(prefs.pushOptIn, true);

  prefs = await NotificationService.setPreferences('client1', undefined, false);
  assert.equal(prefs.pushOptIn, false);
  const skipped = await PushService.notifyPush({
    uid: 'client1', event: 'job_matched', message: 'Matched', jobId: 'j1',
  });
  assert.equal(skipped.status, 'skipped-opted-out');
  assert.equal(skipped.sent, 0);

  prefs = await NotificationService.setPreferences('client1', undefined, true);
  assert.equal(prefs.pushOptIn, true);
});
