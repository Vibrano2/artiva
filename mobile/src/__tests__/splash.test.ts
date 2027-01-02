import { test } from 'node:test';
import assert from 'node:assert';
import {
  SPLASH_MIN_MS, SPLASH_MAX_MS, splashHideDelayMs, shouldHideSplash,
} from '../lib/splash.ts';
import {
  tabLabelFontSize, estimatedTabLabelWidth, TAB_LABEL_MIN_FONT_SCALE,
} from '../lib/tab-labels.ts';
import { CUSTOMER_TAB_ROUTES, ARTISAN_TAB_ROUTES } from '../lib/artisan.ts';

test('splash minimum is a calm hold, not a flash or a long delay', () => {
  assert.ok(SPLASH_MIN_MS >= 900 && SPLASH_MIN_MS <= 1200);
  assert.ok(SPLASH_MAX_MS > SPLASH_MIN_MS && SPLASH_MAX_MS <= 5000);
});

test('ready early still waits out the minimum', () => {
  const startedAt = 1000;
  assert.equal(splashHideDelayMs({ startedAt, now: startedAt, ready: true }), SPLASH_MIN_MS);
  assert.equal(splashHideDelayMs({ startedAt, now: startedAt + 400, ready: true }), SPLASH_MIN_MS - 400);
  assert.equal(shouldHideSplash({ startedAt, now: startedAt + 400, ready: true }), false);
  assert.equal(shouldHideSplash({ startedAt, now: startedAt + SPLASH_MIN_MS, ready: true }), true);
  assert.equal(splashHideDelayMs({ startedAt, now: startedAt + 5000, ready: true }), 0);
});

test('not ready waits for bootstrap but never past the deadline', () => {
  const startedAt = 1000;
  assert.equal(splashHideDelayMs({ startedAt, now: startedAt + 2000, ready: false }), SPLASH_MAX_MS - 2000);
  assert.equal(shouldHideSplash({ startedAt, now: startedAt + 2000, ready: false }), false);
  // Bootstrap failure/hang: deadline hides the splash anyway.
  assert.equal(shouldHideSplash({ startedAt, now: startedAt + SPLASH_MAX_MS, ready: false }), true);
  assert.equal(splashHideDelayMs({ startedAt, now: startedAt + SPLASH_MAX_MS + 1, ready: false }), 0);
});

test('every tab label fits one item at 360dp and 390dp, capped font scale', () => {
  const labels = [...CUSTOMER_TAB_ROUTES, ...ARTISAN_TAB_ROUTES].map((r) => r.title);
  assert.ok(labels.includes('Messages') && labels.includes('Bookings'));
  for (const width of [360, 390]) {
    const itemWidth = width / 5;
    for (const label of labels) {
      assert.ok(
        estimatedTabLabelWidth(label, width) <= itemWidth,
        `${label} at ${width}dp: ${estimatedTabLabelWidth(label, width)} > ${itemWidth}`,
      );
    }
  }
  // Readable floor: shrink-to-fit never goes below 80% of 10.5sp.
  assert.ok(tabLabelFontSize(360) * TAB_LABEL_MIN_FONT_SCALE >= 8.4);
  assert.equal(tabLabelFontSize(390), 11);
});
