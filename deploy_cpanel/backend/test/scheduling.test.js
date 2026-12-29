process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Scheduling = require('../src/services/scheduling');
const { CronService } = require('../src/services/cron');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'artisan1', phone_number: '+2348000000001' },
  'tok-artisan2': { uid: 'artisan2', phone_number: '+2348000000002' },
};

let db; let server; let base;

/** Lagos date string `days` from today. */
const inDays = (days) => Scheduling.addDaysToDateStr(Scheduling.lagosDateStr(new Date()), days);
/** Next Lagos date (strictly future) with the given weekday 0=Sun..6=Sat. */
function nextWeekday(weekday) {
  for (let i = 1; i <= 14; i++) {
    const dateStr = inDays(i);
    if (Scheduling.weekdayOfDateStr(dateStr) === weekday) return dateStr;
  }
  throw new Error('unreachable');
}

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  const now = new Date();
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', first_name: 'Bola' });
  db.seed('users/artisan2', { uid: 'artisan2', role: 'artisan', first_name: 'Chidi' });
  for (const [uid, name] of [['artisan1', 'Bola Ade'], ['artisan2', 'Chidi Obi']]) {
    db.seed(`artisanProfiles/${uid}`, {
      uid, name, first_name: name.split(' ')[0], trade: 'Electricians',
      isVerified: true, is_available: true, available: true,
    });
    db.seed(`privateArtisans/${uid}`, { uid, phone: '+2348000000001' });
  }
  db.seed('jobs/jobDone', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians',
    title: 'Fix wiring', description: 'Rewire the kitchen', location: 'Life Camp',
    budget: 10000, job_value: 10000, locked_job_value: 10000,
    status: 'completed', escrowStatus: 'RELEASED', photos: [], createdAt: now,
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/artisans', require('../src/routes/artisans'));
  app.use('/api/jobs', require('../src/routes/jobs'));
  app.use('/api/recurring-plans', require('../src/routes/recurring'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code, details: err.details || undefined,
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

const weekdayWindows = [1, 2, 3, 4, 5].map((day) => ({ day, enabled: true, start: '08:00', end: '18:00' }));

test('availability: set/get own, validation, slot checks on select + matching exclusion', async () => {
  seed();
  const monday = nextWeekday(1);
  const sunday = nextWeekday(0);
  const blockedMonday = Scheduling.addDaysToDateStr(monday, 7);

  const set = await call('PATCH', '/api/artisans/me/availability', 'tok-artisan', {
    weekly: weekdayWindows, blocked_dates: [blockedMonday],
  });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.equal(set.json.data.availability.configured, true);
  const got = await call('GET', '/api/artisans/me/availability', 'tok-artisan');
  assert.deepEqual(got.json.data.availability.blockedDates, [blockedMonday]);
  // Client has no artisan profile.
  assert.equal((await call('GET', '/api/artisans/me/availability', 'tok-client')).status, 404);
  // Invalid window rejected.
  assert.equal((await call('PATCH', '/api/artisans/me/availability', 'tok-artisan', {
    weekly: [{ day: 1, enabled: true, start: '18:00', end: '08:00' }],
  })).status, 400);

  // Sunday job: artisan1 outside availability -> select 409, matching excludes.
  const sundayJob = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Sunday wiring', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
    scheduled_date: sunday, scheduled_time: '10:00', duration_minutes: 120,
  });
  assert.equal(sundayJob.status, 201, JSON.stringify(sundayJob.json));
  assert.equal(sundayJob.json.data.job.scheduled_local.date, sunday);
  const sundayJobId = sundayJob.json.data.job.job_id;
  const selectSunday = await call('POST', `/api/jobs/${sundayJobId}/select-artisan`, 'tok-client', { artisan_id: 'artisan1' });
  assert.equal(selectSunday.status, 409);
  assert.equal(selectSunday.json.details.reason, 'outside_availability');
  const matches = await call('POST', `/api/jobs/${sundayJobId}/match`, 'tok-client');
  const matchedIds = matches.json.data.matches.map((m) => m.artisan.uid);
  assert.ok(!matchedIds.includes('artisan1'), 'unavailable artisan excluded from scheduled matching');
  assert.ok(matchedIds.includes('artisan2'), 'unconfigured artisan still matchable');

  // Blocked Monday also 409.
  const blockedJob = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Blocked day job', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
    scheduled_date: blockedMonday, scheduled_time: '10:00',
  });
  const selectBlocked = await call('POST', `/api/jobs/${blockedJob.json.data.job.job_id}/select-artisan`, 'tok-client', { artisan_id: 'artisan1' });
  assert.equal(selectBlocked.status, 409);
  assert.equal(selectBlocked.json.details.reason, 'blocked_date');

  // Monday inside window works; overlapping second job conflicts.
  const mondayJob = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Monday wiring', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
    scheduled_date: monday, scheduled_time: '10:00', duration_minutes: 120,
  });
  const mondayJobId = mondayJob.json.data.job.job_id;
  assert.equal((await call('POST', `/api/jobs/${mondayJobId}/select-artisan`, 'tok-client', { artisan_id: 'artisan1' })).status, 200);
  const overlapJob = await call('POST', '/api/jobs', 'tok-client2', {
    trade_needed: 'Electricians', description: 'Overlapping job', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
    scheduled_date: monday, scheduled_time: '11:00', duration_minutes: 120,
  });
  const selectOverlap = await call('POST', `/api/jobs/${overlapJob.json.data.job.job_id}/select-artisan`, 'tok-client2', { artisan_id: 'artisan1' });
  assert.equal(selectOverlap.status, 409);
  assert.equal(selectOverlap.json.code, 'SCHEDULE_CONFLICT');

  // Past / beyond-horizon schedules rejected; ASAP unchanged (null schedule).
  assert.equal((await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Past job', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
    scheduled_for: new Date(Date.now() - 86400000).toISOString(),
  })).status, 400);
  assert.equal((await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Far job', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
    scheduled_date: inDays(120), scheduled_time: '10:00',
  })).status, 400);
  const asap = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'ASAP job', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
  });
  assert.equal(asap.json.data.job.scheduled_for, null);
});

test('reschedule by agreement + cancel rules', async () => {
  seed();
  const day1 = inDays(3); const day2 = inDays(5);
  const created = await call('POST', '/api/jobs', 'tok-client', {
    trade_needed: 'Electricians', description: 'Scheduled job', budget: 9000, location: { city: 'Abuja', area: 'Life Camp' },
    scheduled_date: day1, scheduled_time: '10:00',
  });
  const jobId = created.json.data.job.job_id;
  await call('POST', `/api/jobs/${jobId}/select-artisan`, 'tok-client', { artisan_id: 'artisan1' });

  // Client proposes; client cannot accept own proposal; artisan declines.
  const propose = await call('POST', `/api/jobs/${jobId}/reschedule`, 'tok-client', {
    scheduled_date: day2, scheduled_time: '12:00',
  });
  assert.equal(propose.status, 200, JSON.stringify(propose.json));
  assert.equal(propose.json.data.job.reschedule_proposal.status, 'pending');
  // Time has NOT changed yet.
  assert.equal(db.get(`jobs/${jobId}`).scheduledLocal.date, day1);
  assert.equal((await call('POST', `/api/jobs/${jobId}/reschedule/respond`, 'tok-client', { accept: true })).status, 403);
  assert.equal((await call('POST', `/api/jobs/${jobId}/reschedule/respond`, 'tok-artisan', { accept: false })).status, 200);
  assert.equal(db.get(`jobs/${jobId}`).scheduledLocal.date, day1);

  // Artisan proposes, client accepts: time moves.
  await call('POST', `/api/jobs/${jobId}/reschedule`, 'tok-artisan', {
    scheduled_date: day2, scheduled_time: '12:00',
  });
  const accepted = await call('POST', `/api/jobs/${jobId}/reschedule/respond`, 'tok-client', { accept: true });
  assert.equal(accepted.status, 200);
  assert.equal(db.get(`jobs/${jobId}`).scheduledLocal.date, day2);
  assert.equal(db.get(`jobs/${jobId}`).scheduledLocal.time, '12:00');

  // Stranger cannot propose.
  assert.equal((await call('POST', `/api/jobs/${jobId}/reschedule`, 'tok-client2', {
    scheduled_date: day2, scheduled_time: '13:00',
  })).status, 403);

  // Cancel before payment is free.
  const cancelled = await call('POST', `/api/jobs/${jobId}/cancel`, 'tok-client', {});
  assert.equal(cancelled.status, 200);
  assert.equal(db.get(`jobs/${jobId}`).status, 'cancelled');

  // Cancel after escrow HELD follows refund/dispute rules, not free cancel.
  db.seed('jobs/jobHeld', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians', description: 'Held',
    budget: 9000, status: 'matched', escrowStatus: 'HELD', paymentReference: 'ref-held',
    scheduledFor: Scheduling.localToUtc(inDays(2), '10:00'), createdAt: new Date(),
  });
  const heldCancel = await call('POST', '/api/jobs/jobHeld/cancel', 'tok-client', {});
  assert.equal(heldCancel.status, 409);
  assert.equal(heldCancel.json.code, 'CANCEL_REQUIRES_REFUND_FLOW');
});

test('reminders dedupe + cron never auto-refunds a future scheduled job', async () => {
  seed();
  const now = new Date();
  db.seed('jobs/jobSoon', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians', description: 'Soon',
    budget: 9000, status: 'matched', escrowStatus: 'HELD', paymentReference: 'ref-soon',
    scheduledFor: new Date(now.getTime() + 60 * 60 * 1000), durationMinutes: 120, createdAt: now,
  });
  db.seed('jobs/jobTomorrow', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians', description: 'Tomorrow',
    budget: 9000, status: 'matched', escrowStatus: 'HELD', paymentReference: 'ref-tomorrow',
    scheduledFor: new Date(now.getTime() + 20 * 60 * 60 * 1000), durationMinutes: 120, createdAt: now,
  });
  const first = await Scheduling.sendJobReminders(now);
  assert.equal(first.sent, 4); // 2 jobs x both parties
  const second = await Scheduling.sendJobReminders(now);
  assert.equal(second.sent, 0); // deduped
  const notifications = [...db.store.entries()].filter(([path]) => path.startsWith('notifications/'));
  assert.equal(notifications.filter(([, n]) => n.type === 'job_reminder').length, 4);

  // Future scheduled HELD job with a stale (past) no-response deadline and
  // no artisan message: cron must not refund before the slot.
  db.seed('jobs/jobFuture', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Electricians', description: 'Future',
    budget: 9000, status: 'matched', escrowStatus: 'HELD', paymentReference: 'ref-future',
    scheduledFor: Scheduling.localToUtc(inDays(3), '10:00'),
    noResponseDeadline: new Date(now.getTime() - 60 * 60 * 1000), createdAt: now,
  });
  const result = await CronService.checkNoResponseTimers();
  assert.equal(result.processed, 0);
  assert.equal(db.get('jobs/jobFuture').escrowStatus, 'HELD');
  // Deadline helper: slot + 4h for future jobs, now + 4h for ASAP.
  const futureDeadline = Scheduling.noResponseDeadlineFor(db.get('jobs/jobFuture'), now);
  assert.equal(futureDeadline.getTime(), db.get('jobs/jobFuture').scheduledFor.getTime() + 4 * 3600000);
  const asapDeadline = Scheduling.noResponseDeadlineFor({}, now);
  assert.equal(asapDeadline.getTime(), now.getTime() + 4 * 3600000);
});

test('recurring: propose/accept/generate idempotent, skip/pause/cancel, expiry', async () => {
  seed();
  const startDate = inDays(1);
  const created = await call('POST', '/api/recurring-plans', 'tok-client', {
    artisan_id: 'artisan1', source_job_id: 'jobDone', cadence: 'weekly',
    start_date: startDate, time_local: '10:00', duration_minutes: 120,
    description: 'Weekly wiring check', budget: 10000,
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const planId = created.json.data.plan.id;
  assert.equal(created.json.data.plan.status, 'pending_artisan');

  // Isolation: other client/artisan cannot see or accept it.
  assert.equal((await call('GET', `/api/recurring-plans/${planId}`, 'tok-client2')).status, 403);
  assert.equal((await call('POST', `/api/recurring-plans/${planId}/accept`, 'tok-artisan2')).status, 403);
  assert.equal((await call('GET', '/api/recurring-plans', 'tok-client2')).json.count, 0);

  const accepted = await call('POST', `/api/recurring-plans/${planId}/accept`, 'tok-artisan');
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  assert.equal(accepted.json.data.plan.status, 'active');
  // First occurrence (tomorrow, inside 7-day window) generated on accept.
  const occId = `occ_${planId}_${startDate}`;
  const occurrence = db.get(`jobs/${occId}`);
  assert.ok(occurrence, 'occurrence job generated');
  assert.equal(occurrence.status, 'matched');
  assert.equal(occurrence.escrowStatus, 'unfunded'); // pay per visit, never auto-charged
  assert.ok(occurrence.paymentDeadline, 'unpaid deadline set');

  // Generation is idempotent across cron re-runs.
  const rerun = await Scheduling.generateOccurrences(new Date());
  assert.equal(rerun.generated, 0);
  const occJobs = [...db.store.keys()].filter((p) => p.startsWith(`jobs/occ_${planId}_`));
  assert.equal(occJobs.length, 1);

  // Skip next occurrence (+7d), then pause/resume.
  const skip = await call('POST', `/api/recurring-plans/${planId}/skip-next`, 'tok-client');
  assert.equal(skip.status, 200, JSON.stringify(skip.json));
  assert.equal(skip.json.data.plan.skipped_date, Scheduling.addDaysToDateStr(startDate, 7));
  assert.equal(skip.json.data.plan.next_occurrence_date, Scheduling.addDaysToDateStr(startDate, 14));
  assert.equal((await call('POST', `/api/recurring-plans/${planId}/pause`, 'tok-artisan')).status, 403);
  assert.equal((await call('POST', `/api/recurring-plans/${planId}/pause`, 'tok-client')).json.data.plan.status, 'paused');
  assert.equal((await call('POST', `/api/recurring-plans/${planId}/resume`, 'tok-client')).json.data.plan.status, 'active');

  // Unpaid occurrence past deadline auto-cancels; plan continues.
  db.store.get(`jobs/${occId}`).paymentDeadline = new Date(Date.now() - 1000);
  const expired = await Scheduling.expireUnpaidOccurrences(new Date());
  assert.equal(expired.expired, 1);
  assert.equal(db.get(`jobs/${occId}`).status, 'cancelled');
  assert.equal(db.get(`recurringPlans/${planId}`).status, 'active');

  // Cancel by artisan: unpaid occurrences cancelled, plan closed.
  const cancelled = await call('POST', `/api/recurring-plans/${planId}/cancel`, 'tok-artisan');
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.json.data.plan.status, 'cancelled');
});

test('recurring cadence dates incl. month-end clamp + plan validation', async () => {
  assert.equal(
    Scheduling.occurrenceDateStr({ cadence: 'monthly', startDate: '2027-01-31' }, 1),
    '2027-02-28',
  );
  assert.equal(
    Scheduling.occurrenceDateStr({ cadence: 'monthly', startDate: '2027-01-31' }, 2),
    '2027-03-31',
  );
  assert.equal(
    Scheduling.occurrenceDateStr({ cadence: 'biweekly', startDate: '2027-01-06' }, 2),
    '2027-02-03',
  );
  seed();
  // Past start, bad cadence, self-plan rejected.
  assert.equal((await call('POST', '/api/recurring-plans', 'tok-client', {
    artisan_id: 'artisan1', cadence: 'weekly', start_date: inDays(-1), time_local: '10:00',
    description: 'x', budget: 5000, trade: 'Electricians',
  })).status, 400);
  assert.equal((await call('POST', '/api/recurring-plans', 'tok-client', {
    artisan_id: 'artisan1', cadence: 'daily', start_date: inDays(1), time_local: '10:00',
    description: 'x', budget: 5000, trade: 'Electricians',
  })).status, 400);
  assert.equal((await call('POST', '/api/recurring-plans', 'tok-artisan', {
    artisan_id: 'artisan1', cadence: 'weekly', start_date: inDays(1), time_local: '10:00',
    description: 'x', budget: 5000, trade: 'Electricians',
  })).status, 400);
});
