import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  roleOf, visibleTabNames, ALL_TAB_SCREENS, verificationState,
  dashboardCounts, ratingSummary, lagosDateKey, calendarEvents,
  groupEventsByDate, weekKeys, monthGrid, validateAvailability,
  availabilityPayload, daysFromAvailability,
} from '../lib/artisan.ts';

test('role tab selection from real profile role only', () => {
  assert.equal(roleOf({ role: 'artisan' }), 'artisan');
  assert.equal(roleOf({ role: 'client' }), 'customer');
  assert.equal(roleOf(null), 'customer');
  assert.deepEqual(visibleTabNames('artisan'), ['dashboard', 'jobs', 'calendar', 'wallet', 'profile']);
  assert.deepEqual(visibleTabNames('customer'), ['index', 'messages', 'post', 'bookings', 'profile']);
  for (const name of [...visibleTabNames('artisan'), ...visibleTabNames('customer')]) {
    assert.ok((ALL_TAB_SCREENS as readonly string[]).includes(name));
  }
});

test('verification state: DEMO never verified, pending honest', () => {
  assert.equal(verificationState({ is_demo: true, is_verified: true }), 'demo');
  assert.equal(verificationState({ verification_status: 'pending' }), 'pending');
  assert.equal(verificationState({ verification_status: 'approved' }), 'approved');
  assert.equal(verificationState({ is_verified: true }), 'approved');
  assert.equal(verificationState({ verification_status: 'rejected' }), 'rejected');
  assert.equal(verificationState(null), 'unknown');
});

test('dashboard counts from real jobs and invitations', () => {
  const counts = dashboardCounts(
    [{ status: 'matched' }, { status: 'in_progress' }, { status: 'completed' }, { status: 'cancelled' }],
    [{ status: 'invited', quote_status: 'open' }, { status: 'invited', quote_status: 'closed' }],
  );
  assert.deepEqual(counts, { newRequests: 1, activeJobs: 2, completedJobs: 1, totalJobs: 4 });
  assert.deepEqual(dashboardCounts([], []), { newRequests: 0, activeJobs: 0, completedJobs: 0, totalJobs: 0 });
});

test('rating summary: no reviews means no invented rating', () => {
  assert.deepEqual(ratingSummary([]), { count: 0, average: null });
  assert.deepEqual(ratingSummary([{ rating: 5 }, { score: 4 }, { rating: 0 }]), { count: 2, average: 4.5 });
});

test('calendar grouping uses Lagos date and real schedules only', () => {
  assert.equal(lagosDateKey('2027-01-01T23:30:00.000Z'), '2027-01-02');
  assert.equal(lagosDateKey('2027-01-15'), '2027-01-15');
  assert.equal(lagosDateKey('not a date'), null);
  const events = calendarEvents(
    [{ id: 'a', title: 'Fix tap', status: 'matched', scheduled_for: '2027-01-10T09:00:00.000Z' }, { id: 'b', title: 'No date' }],
    [{ id: 'p', title: 'Cleaning', status: 'active', next_occurrence_date: '2027-01-10', time_local: '10:00' }],
  );
  assert.equal(events.length, 2);
  const grouped = groupEventsByDate(events);
  assert.equal(grouped['2027-01-10'].length, 2);
});

test('week and month grids', () => {
  const week = weekKeys('2027-01-13'); // Wednesday
  assert.equal(week.length, 7);
  assert.equal(week[0], '2027-01-10');
  assert.equal(week[6], '2027-01-16');
  const grid = monthGrid(2027, 2);
  const flat = grid.flat().filter(Boolean);
  assert.equal(flat.length, 28);
  assert.equal(flat[0], '2027-02-01');
  assert.ok(grid.every((row) => row.length === 7));
});

test('availability validation mirrors backend rules', () => {
  const ok = Array.from({ length: 7 }, () => ({ enabled: true, start: '08:00', end: '18:00' }));
  assert.equal(validateAvailability(ok, ['2027-01-15']), null);
  const badTime = ok.map((d, i) => (i === 1 ? { enabled: true, start: '18:00', end: '08:00' } : d));
  assert.match(validateAvailability(badTime, []) || '', /after opening/);
  assert.match(validateAvailability(ok, ['2027-02-30']) || '', /real calendar/);
  assert.match(validateAvailability(ok, ['15/01/2027']) || '', /2027-01-15/);
  const payload = availabilityPayload(ok, ['2027-01-15', '2027-01-15']);
  assert.equal(payload.weekly.length, 7);
  assert.deepEqual(payload.blocked_dates, ['2027-01-15']);
  const days = daysFromAvailability({ weekly: { 1: [{ start: '09:00', end: '17:00' }] } });
  assert.deepEqual(days[1], { enabled: true, start: '09:00', end: '17:00' });
  assert.equal(days[0].enabled, false);
});
