import { test } from 'node:test';
import assert from 'node:assert';
import { compareVersions, gateState, pushRoute, badgeCount } from '../lib/native.ts';

test('version compare', () => {
  assert.equal(compareVersions('1.0.1', '1.0.1'), 0);
  assert.equal(compareVersions('1.0.1', '1.1.0'), -1);
  assert.equal(compareVersions('2.0.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('banana', '0.0.0'), 0);
});

test('app gate fails open and maintenance wins', () => {
  assert.equal(gateState(null, '1.0.1'), 'ok');
  assert.equal(gateState(undefined, '1.0.1'), 'ok');
  assert.equal(gateState({ min_version: 'banana' }, '1.0.1'), 'ok');
  assert.equal(gateState({ min_version: '1.0.0' }, '1.0.1'), 'ok');
  assert.equal(gateState({ min_version: '1.1.0' }, '1.0.1'), 'update');
  assert.equal(gateState({ min_version: '9.9.9', maintenance: true }, '1.0.1'), 'maintenance');
  assert.equal(gateState({ maintenance: false }, '1.0.1'), 'ok');
});

test('push deep links route only to known internal screens', () => {
  assert.deepEqual(pushRoute({ event: 'chat_message', jobId: 'j1' }),
    { pathname: '/chat', params: { jobId: 'j1' } });
  assert.deepEqual(pushRoute({ event: 'job_matched', jobId: 'j2' }),
    { pathname: '/job', params: { id: 'j2' } });
  assert.deepEqual(pushRoute({ url: '/jobs/abc-123' }),
    { pathname: '/job', params: { id: 'abc-123' } });
  assert.deepEqual(pushRoute({ url: '/wallet' }), { pathname: '/(tabs)/wallet' });
  assert.deepEqual(pushRoute({ url: 'https://evil.example/phish' }),
    { pathname: '/notifications' });
  assert.deepEqual(pushRoute(null), { pathname: '/notifications' });
  assert.deepEqual(pushRoute({ event: 'push_test', url: '/' }),
    { pathname: '/notifications' });
});

test('badge count capped and floored', () => {
  assert.equal(badgeCount(3), 3);
  assert.equal(badgeCount(250), 99);
  assert.equal(badgeCount(-2), 0);
  assert.equal(badgeCount('x'), 0);
});
