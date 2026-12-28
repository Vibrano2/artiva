process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.ACADEMY_RETAKE_COOLDOWN_MINUTES;
delete process.env.ACADEMY_MAX_ATTEMPTS_PER_DAY;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Notifications = require('../src/services/notifications');
const Academy = require('../src/services/academy');
const Trust = require('../src/services/trust');
const { AdminAnalyticsService } = require('../src/services/adminAnalytics');

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-artisan': { uid: 'artisan1' },
  'tok-artisan2': { uid: 'artisan2' },
  'tok-client': { uid: 'client1' },
};

let db; let server; let base;

function seedArtisan(uid, overrides = {}, priv = {}) {
  db.seed(`users/${uid}`, { uid, role: 'artisan', first_name: 'Tunde', last_name: 'Bello' });
  db.seed(`artisanProfiles/${uid}`, {
    uid, first_name: 'Tunde', last_name: 'Bello', name: 'Tunde Bello',
    trade: 'Plumbing', location: 'Life Camp, Abuja', services: ['Plumbing'],
    bio: 'Plumber with ten years of experience.', isVerified: true,
    catalogueOptIn: true, publicSlug: `tunde-bello-plumbing-${uid}`,
    trustTier: 'verified', trustBadges: [],
    createdAt: new Date(Date.now() - 90 * 86400000),
    ...overrides,
  });
  db.seed(`privateArtisans/${uid}`, {
    uid,
    bankDetails: { accountNumber: '0123456789', bankCode: '058', bankVerified: true },
    availabilitySchedule: { weekly: { 1: [{ start: '08:00', end: '17:00' }] }, blockedDates: [] },
    ...priv,
  });
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Notifications._resetForTests();
  delete process.env.ACADEMY_RETAKE_COOLDOWN_MINUTES;
  delete process.env.ACADEMY_MAX_ATTEMPTS_PER_DAY;
  db.seed('users/admin1', { uid: 'admin1', role: 'admin' });
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  seedArtisan('artisan1');
  seedArtisan('artisan2');
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing', status: 'completed',
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/academy', require('../src/routes/academy'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, path, token, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function seedCore() {
  const res = await call('POST', '/api/admin/academy/seed', 'tok-admin', {});
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.data;
}

/** Correct answers from the server-side seed definition (never from the API). */
function seedAnswers(slug) {
  const seedModule = Academy.SEED_MODULES.find((m) => m.slug === slug);
  const answers = {};
  seedModule.questions.forEach((q, i) => { answers[`${slug}-q${i + 1}`] = q.correctIndex; });
  return answers;
}

async function passModule(token, slug) {
  const academy = await call('GET', '/api/academy', token);
  const mod = academy.json.data.modules.find((m) => m.id === slug);
  assert.ok(mod, `module ${slug} visible`);
  for (const lesson of mod.lessons) {
    // eslint-disable-next-line no-await-in-loop
    const done = await call(
      'POST', `/api/academy/modules/${slug}/lessons/${lesson.id}/complete`, token, {},
    );
    assert.equal(done.status, 200, JSON.stringify(done.json));
  }
  const quiz = await call('POST', `/api/academy/modules/${slug}/quiz`, token, {
    answers: seedAnswers(slug),
  });
  assert.equal(quiz.status, 200, JSON.stringify(quiz.json));
  assert.equal(quiz.json.data.passed, true);
  return quiz.json.data;
}

async function passAllCore(token = 'tok-artisan') {
  for (const seedModule of Academy.SEED_MODULES) {
    // eslint-disable-next-line no-await-in-loop
    await passModule(token, seedModule.slug);
  }
}

test('checklist: computed from real state, progress %, deep links, no bank values', async () => {
  seed();
  const res = await call('GET', '/api/academy/checklist', 'tok-artisan');
  assert.equal(res.status, 200);
  const { checklist } = res.json.data;
  assert.equal(checklist.total, 8);
  assert.equal(checklist.completed, 8, JSON.stringify(checklist.items));
  assert.equal(checklist.progress_percent, 100);
  for (const item of checklist.items) {
    assert.ok(item.deep_link.screen, `${item.id} has a deep link`);
    assert.equal(item.complete, true, item.id);
  }
  assert.ok(!JSON.stringify(res.json).includes('0123456789'), 'bank account never returned');

  // Incomplete artisan: unverified, no bank/availability/catalogue decision/job.
  seed();
  seedArtisan('artisan1', {
    isVerified: false, catalogueOptIn: undefined, publicSlug: null,
    bio: '', trustTier: 'unverified',
  }, { bankDetails: null, availabilitySchedule: null });
  db.store.delete('jobs/job1');
  const res2 = await call('GET', '/api/academy/checklist', 'tok-artisan');
  const items = Object.fromEntries(res2.json.data.checklist.items.map((i) => [i.id, i]));
  assert.equal(items.profile_complete.complete, false);
  assert.match(items.profile_complete.detail, /bio/);
  assert.equal(items.id_verified.complete, false);
  assert.equal(items.bank_details.complete, false);
  assert.equal(items.availability_set.complete, false);
  assert.equal(items.catalogue_decision.complete, false);
  assert.equal(items.public_profile.complete, false);
  assert.equal(items.first_job_completed.complete, false);
  assert.equal(items.trust_tier.complete, false);
  assert.equal(res2.json.data.checklist.progress_percent, 0);

  // Explicit catalogue opt-out is a decision and counts complete.
  db.seed('artisanProfiles/artisan1', {
    ...db.get('artisanProfiles/artisan1'), catalogueOptIn: false,
  });
  const res3 = await call('GET', '/api/academy/checklist', 'tok-artisan');
  const decided = res3.json.data.checklist.items.find((i) => i.id === 'catalogue_decision');
  assert.equal(decided.complete, true);
  assert.match(decided.detail, /Opted out/);
});

test('seed: 5 core modules published, idempotent, admin edits preserved', async () => {
  seed();
  const first = await seedCore();
  assert.equal(first.created.length, 5);
  assert.deepEqual(first.created, Academy.SEED_MODULES.map((m) => m.slug));

  const academy = await call('GET', '/api/academy', 'tok-artisan');
  assert.equal(academy.json.data.modules.length, 5);
  assert.ok(academy.json.data.modules.every((m) => m.core && m.lessons.length === 2));
  assert.equal(academy.json.data.certification.certified, false);
  assert.equal(academy.json.data.certification.core_total, 5);

  await call('PATCH', '/api/admin/academy/modules/safety-sos-arrival', 'tok-admin', {
    title: 'Safety (edited by admin)',
  });
  const second = await seedCore();
  assert.equal(second.created.length, 0);
  assert.equal(second.skipped.length, 5);
  assert.equal(db.get('academyModules/safety-sos-arrival').title, 'Safety (edited by admin)');
});

test('quiz questions never leak correct answers to artisans', async () => {
  seed();
  await seedCore();
  const academy = await call('GET', '/api/academy', 'tok-artisan');
  const raw = JSON.stringify(academy.json);
  assert.ok(!raw.includes('correct_index'), 'no correct_index');
  assert.ok(!raw.includes('correctIndex'), 'no correctIndex');
  assert.ok(!raw.includes('explanation'), 'no explanation');
  const mod = academy.json.data.modules[0];
  assert.equal(mod.quiz.questions.length, 3);
  assert.deepEqual(
    Object.keys(mod.quiz.questions[0]).sort(),
    ['id', 'module_id', 'options', 'order', 'prompt'],
  );
  // Admin view does include the answer key (admin-only route).
  const admin = await call('GET', '/api/admin/academy/modules', 'tok-admin');
  assert.ok(JSON.stringify(admin.json).includes('correct_index'));
  const forbidden = await call('GET', '/api/admin/academy/modules', 'tok-artisan');
  assert.equal(forbidden.status, 403);
});

test('lesson gate, grading, fail + cooldown, then pass after cooldown', async () => {
  seed();
  await seedCore();
  const slug = 'safety-sos-arrival';

  const early = await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', {
    answers: seedAnswers(slug),
  });
  assert.equal(early.status, 409);
  assert.equal(early.json.code, 'LESSONS_INCOMPLETE');

  const academy = await call('GET', '/api/academy', 'tok-artisan');
  const mod = academy.json.data.modules.find((m) => m.id === slug);
  for (const lesson of mod.lessons) {
    // eslint-disable-next-line no-await-in-loop
    await call('POST', `/api/academy/modules/${slug}/lessons/${lesson.id}/complete`, 'tok-artisan', {});
  }
  // Idempotent lesson completion.
  const again = await call(
    'POST', `/api/academy/modules/${slug}/lessons/${mod.lessons[0].id}/complete`, 'tok-artisan', {},
  );
  assert.equal(again.json.data.already_completed, true);

  const wrong = Object.fromEntries(
    Object.entries(seedAnswers(slug)).map(([k, v]) => [k, (v + 1) % 3]),
  );
  const failed = await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', {
    answers: wrong,
  });
  assert.equal(failed.status, 200);
  assert.equal(failed.json.data.passed, false);
  assert.equal(failed.json.data.score_percent, 0);
  assert.ok(failed.json.data.retry_after, 'cooldown retry time given');
  assert.ok(!JSON.stringify(failed.json).includes('correct_index'));

  const tooSoon = await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', {
    answers: seedAnswers(slug),
  });
  assert.equal(tooSoon.status, 429);
  assert.equal(tooSoon.json.code, 'RETAKE_COOLDOWN');

  // After the cooldown (service clock injection) the retake passes.
  const passed = await Academy.submitQuiz(
    'artisan1', slug, { answers: seedAnswers(slug) },
    new Date(Date.now() + 31 * 60000),
  );
  assert.equal(passed.passed, true);
  assert.equal(passed.score_percent, 100);

  const repeat = await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', {
    answers: seedAnswers(slug),
  });
  assert.equal(repeat.status, 409);
  assert.equal(repeat.json.code, 'ALREADY_PASSED');
});

test('attempt limit per day is enforced', async () => {
  seed();
  await seedCore();
  process.env.ACADEMY_RETAKE_COOLDOWN_MINUTES = '0';
  process.env.ACADEMY_MAX_ATTEMPTS_PER_DAY = '2';
  const slug = 'trust-tiers';
  const academy = await call('GET', '/api/academy', 'tok-artisan');
  const mod = academy.json.data.modules.find((m) => m.id === slug);
  for (const lesson of mod.lessons) {
    // eslint-disable-next-line no-await-in-loop
    await call('POST', `/api/academy/modules/${slug}/lessons/${lesson.id}/complete`, 'tok-artisan', {});
  }
  const wrong = Object.fromEntries(
    Object.entries(seedAnswers(slug)).map(([k, v]) => [k, (v + 1) % 3]),
  );
  assert.equal((await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', { answers: wrong })).status, 200);
  assert.equal((await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', { answers: wrong })).status, 200);
  const third = await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', { answers: wrong });
  assert.equal(third.status, 429);
  assert.equal(third.json.code, 'ATTEMPT_LIMIT');
  delete process.env.ACADEMY_RETAKE_COOLDOWN_MINUTES;
  delete process.env.ACADEMY_MAX_ATTEMPTS_PER_DAY;
});

test('incomplete/invalid answers are rejected and not recorded', async () => {
  seed();
  await seedCore();
  const slug = 'quality-communication';
  const academy = await call('GET', '/api/academy', 'tok-artisan');
  const mod = academy.json.data.modules.find((m) => m.id === slug);
  for (const lesson of mod.lessons) {
    // eslint-disable-next-line no-await-in-loop
    await call('POST', `/api/academy/modules/${slug}/lessons/${lesson.id}/complete`, 'tok-artisan', {});
  }
  const partial = await call('POST', `/api/academy/modules/${slug}/quiz`, 'tok-artisan', {
    answers: { [`${slug}-q1`]: 0 },
  });
  assert.equal(partial.status, 400);
  assert.equal(partial.json.code, 'ANSWERS_INCOMPLETE');
  const attempts = [...db.store.keys()].filter((p) => p.startsWith('academyAttempts/'));
  assert.equal(attempts.length, 0);
});

test('passing all core modules awards badge + certificate (honest internal claim)', async () => {
  seed();
  await seedCore();

  const beforeCert = await call('GET', '/api/academy/certificate', 'tok-artisan');
  assert.equal(beforeCert.status, 409);
  assert.equal(beforeCert.json.code, 'NOT_CERTIFIED');

  await passAllCore();

  const profile = db.get('artisanProfiles/artisan1');
  assert.equal(profile.academyCertified, true);
  assert.equal(profile.academyCorePassed, 5);
  assert.equal(profile.academyCoreTotal, 5);
  assert.ok(profile.trustBadges.some((b) => b.id === 'academy_certified'));
  assert.ok(Trust.storedTrust(profile).badges.some((b) => b.id === 'academy_certified'));

  // Trust recompute preserves/earns the badge from real passes.
  const trust = await Trust.recompute('artisan1', { reason: 'test', notifyArtisan: false });
  assert.equal(trust.stats.academy_certified, true);
  assert.ok(trust.earned_badges.some((b) => b.id === 'academy_certified'));
  const badge = trust.badges.find((b) => b.id === 'academy_certified');
  assert.match(badge.criteria, /internal training/);
  assert.match(badge.criteria, /not an external accreditation/);

  const cert = await call('GET', '/api/academy/certificate', 'tok-artisan');
  assert.equal(cert.status, 200);
  const { certificate } = cert.json.data;
  assert.equal(certificate.artisan_name, 'Tunde Bello');
  assert.equal(certificate.issuer, 'Artiva Academy');
  assert.equal(certificate.modules.length, 5);
  assert.ok(certificate.modules.every((m) => m.passed_at && m.score_percent === 100));
  assert.match(certificate.reference, /^ACA-[A-F0-9]{12}$/);
  assert.match(certificate.disclaimer, /not an external accreditation/);
  assert.ok(certificate.certified_at);
});

test('new published core module lapses badge + certificate until passed', async () => {
  seed();
  await seedCore();
  await passAllCore();
  assert.equal(db.get('artisanProfiles/artisan1').academyCertified, true);

  const created = await call('POST', '/api/admin/academy/modules', 'tok-admin', {
    title: 'Working in occupied homes', category: 'quality',
    core: true, published: true, order: 6, pass_mark: 50,
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const moduleId = created.json.data.module.id;

  const profile = db.get('artisanProfiles/artisan1');
  assert.equal(profile.academyCertified, false, 'badge lapses on new core module');
  assert.equal(profile.academyCoreTotal, 6);
  assert.ok(!profile.trustBadges.some((b) => b.id === 'academy_certified'));
  assert.ok(!Trust.storedTrust(profile).badges.some((b) => b.id === 'academy_certified'));
  const cert = await call('GET', '/api/academy/certificate', 'tok-artisan');
  assert.equal(cert.status, 409);

  // Complete the renewal module -> badge returns.
  await call('POST', `/api/admin/academy/modules/${moduleId}/lessons`, 'tok-admin', {
    title: 'Respect the home', body: 'Protect floors, ask before moving items, clean up.',
    order: 1, estimated_minutes: 3, published: true,
  });
  const question = await call('POST', `/api/admin/academy/modules/${moduleId}/questions`, 'tok-admin', {
    prompt: 'Before moving a client item you should…',
    options: ['Just move it', 'Ask the client first'], correct_index: 1, order: 1,
  });
  const qid = question.json.data.question.id;
  const academy = await call('GET', '/api/academy', 'tok-artisan');
  const mod = academy.json.data.modules.find((m) => m.id === moduleId);
  await call(
    'POST', `/api/academy/modules/${moduleId}/lessons/${mod.lessons[0].id}/complete`, 'tok-artisan', {},
  );
  const quiz = await call('POST', `/api/academy/modules/${moduleId}/quiz`, 'tok-artisan', {
    answers: { [qid]: 1 },
  });
  assert.equal(quiz.json.data.passed, true);
  assert.equal(db.get('artisanProfiles/artisan1').academyCertified, true);
  assert.equal((await call('GET', '/api/academy/certificate', 'tok-artisan')).status, 200);
});

test('admin CRUD: unpublished hidden from artisans, lesson/question validation', async () => {
  seed();
  const created = await call('POST', '/api/admin/academy/modules', 'tok-admin', {
    title: 'Draft module', category: 'general', core: false, published: false,
  });
  assert.equal(created.status, 201);
  const moduleId = created.json.data.module.id;

  const academy = await call('GET', '/api/academy', 'tok-artisan');
  assert.ok(!academy.json.data.modules.some((m) => m.id === moduleId), 'draft hidden');
  const complete = await call(
    'POST', `/api/academy/modules/${moduleId}/lessons/x/complete`, 'tok-artisan', {},
  );
  assert.equal(complete.status, 404);

  const badVideo = await call('POST', `/api/admin/academy/modules/${moduleId}/lessons`, 'tok-admin', {
    title: 'L1', body: 'Body', video_url: 'http://insecure.example/video',
  });
  assert.equal(badVideo.status, 400);
  assert.equal(badVideo.json.code, 'INVALID_VIDEO_URL');

  const lesson = await call('POST', `/api/admin/academy/modules/${moduleId}/lessons`, 'tok-admin', {
    title: 'L1', body: 'Body text', video_url: 'https://example.com/video',
    order: 1, estimated_minutes: 6,
  });
  assert.equal(lesson.status, 201);
  assert.equal(lesson.json.data.module.lessons[0].video_url, 'https://example.com/video');
  assert.equal(lesson.json.data.module.estimated_minutes, 6);

  const badQuestion = await call('POST', `/api/admin/academy/modules/${moduleId}/questions`, 'tok-admin', {
    prompt: 'Q?', options: ['A', 'B'], correct_index: 5,
  });
  assert.equal(badQuestion.status, 400);
  assert.equal(badQuestion.json.code, 'INVALID_CORRECT_INDEX');

  const question = await call('POST', `/api/admin/academy/modules/${moduleId}/questions`, 'tok-admin', {
    prompt: 'Q?', options: ['A', 'B'], correct_index: 0,
  });
  assert.equal(question.status, 201);
  const qid = question.json.data.question.id;
  const patched = await call(
    'PATCH', `/api/admin/academy/modules/${moduleId}/questions/${qid}`, 'tok-admin',
    { correct_index: 1 },
  );
  assert.equal(patched.json.data.question.correct_index, 1);

  // Publish -> visible; delete question/lesson/module.
  await call('PATCH', `/api/admin/academy/modules/${moduleId}`, 'tok-admin', { published: true });
  const academy2 = await call('GET', '/api/academy', 'tok-artisan');
  assert.ok(academy2.json.data.modules.some((m) => m.id === moduleId));
  assert.equal((await call('DELETE', `/api/admin/academy/modules/${moduleId}/questions/${qid}`, 'tok-admin')).status, 200);
  const lessonId = lesson.json.data.module.lessons[0].id;
  assert.equal((await call('DELETE', `/api/admin/academy/modules/${moduleId}/lessons/${lessonId}`, 'tok-admin')).status, 200);
  assert.equal((await call('DELETE', `/api/admin/academy/modules/${moduleId}`, 'tok-admin')).status, 200);
  assert.equal(db.get(`academyModules/${moduleId}`), undefined);

  const badCategory = await call('POST', '/api/admin/academy/modules', 'tok-admin', {
    title: 'X', category: 'nonsense',
  });
  assert.equal(badCategory.status, 400);
  const duplicate = await call('POST', '/api/admin/academy/modules', 'tok-admin', {
    title: 'Dup', category: 'general',
  });
  assert.equal(duplicate.status, 201);
  const duplicate2 = await call('POST', '/api/admin/academy/modules', 'tok-admin', {
    title: 'Dup', category: 'general',
  });
  assert.equal(duplicate2.status, 409);
});

test('isolation: own progress only, clients have no academy, unauth rejected', async () => {
  seed();
  await seedCore();
  await passModule('tok-artisan', 'safety-sos-arrival');

  const other = await call('GET', '/api/academy', 'tok-artisan2');
  const mod = other.json.data.modules.find((m) => m.id === 'safety-sos-arrival');
  assert.equal(mod.progress.passed, false);
  assert.equal(mod.progress.attempts, 0);
  assert.equal(mod.progress.lessons_completed, 0);
  assert.equal(other.json.data.certification.core_passed, 0);

  const client = await call('GET', '/api/academy', 'tok-client');
  assert.equal(client.status, 404);
  assert.equal(client.json.code, 'ARTISAN_NOT_FOUND');
  const clientChecklist = await call('GET', '/api/academy/checklist', 'tok-client');
  assert.equal(clientChecklist.status, 404);

  assert.equal((await call('GET', '/api/academy', null)).status, 401);
  assert.equal((await call('GET', '/api/admin/academy/stats', 'tok-artisan')).status, 403);
  assert.equal((await call('POST', '/api/admin/academy/seed', 'tok-artisan', {})).status, 403);
});

test('admin stats + analytics integration report real enrolment/pass/certified', async () => {
  seed();
  await seedCore();
  await passAllCore('tok-artisan');
  await passModule('tok-artisan2', 'safety-sos-arrival');

  const res = await call('GET', '/api/admin/academy/stats', 'tok-admin');
  assert.equal(res.status, 200);
  const { stats } = res.json.data;
  assert.equal(stats.modules_published, 5);
  assert.equal(stats.core_modules, 5);
  assert.equal(stats.enrolled, 2);
  assert.equal(stats.certified, 1);
  assert.equal(stats.certification_rate, 50);
  assert.equal(stats.attempts, 6);
  assert.equal(stats.pass_rate, 100);
  const safety = stats.per_module.find((m) => m.module_id === 'safety-sos-arrival');
  assert.equal(safety.enrolled, 2);
  assert.equal(safety.completed, 2);
  assert.equal(safety.pass_rate, 100);
  const trustModule = stats.per_module.find((m) => m.module_id === 'trust-tiers');
  assert.equal(trustModule.completed, 1);

  const analytics = await AdminAnalyticsService.getAnalytics({});
  assert.equal(analytics.kpis.academy.enrolled, 2);
  assert.equal(analytics.kpis.academy.certified_current, 1);
  assert.equal(analytics.kpis.academy.core_modules, 5);
  assert.ok(analytics.kpis.academy.per_module.length === 5);
  assert.match(analytics.definitions.academy, /certified_current/);
  assert.equal(analytics.kpis.trust_badge_counts.academy_certified, 1);
});
