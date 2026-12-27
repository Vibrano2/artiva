import {test} from 'node:test';
import assert from 'node:assert';
import en from '../locales/en.ts';
import ha from '../locales/ha.ts';
import yo from '../locales/yo.ts';
import ig from '../locales/ig.ts';
import pcm from '../locales/pcm.ts';

const LOCALES: Record<string, Record<string, string>> = {en, ha, yo, ig, pcm};

test('all locales have exactly the same keys as en', () => {
  const enKeys = Object.keys(en).sort();
  assert.ok(enKeys.length > 0);
  for (const [code, dict] of Object.entries(LOCALES)) {
    assert.deepEqual(Object.keys(dict).sort(), enKeys, `${code} key set differs from en`);
  }
});

test('every translation is a non-empty string', () => {
  for (const [code, dict] of Object.entries(LOCALES)) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, 'string', `${code}[${key}] is not a string`);
      assert.ok(value.trim().length > 0, `${code}[${key}] is empty`);
    }
  }
});

test('en dictionary is the identity map (keys are the source strings)', () => {
  for (const [key, value] of Object.entries(en)) assert.equal(value, key);
});

test('fee disclosure is present in every locale (₦500 + 1% levy client fees, 10%/7% artisan commission, Pro/referral prices)', () => {
  const clientFee = 'Clients pay the job budget plus a flat ₦500 platform fee and a 1% guarantee levy.';
  const artisanFee = 'Artisans pay 10% commission on earnings (7% with Artiva Pro).';
  for (const [code, dict] of Object.entries(LOCALES)) {
    assert.ok(dict[clientFee]?.includes('₦500'), `${code} client fee copy missing ₦500`);
    assert.ok(dict[artisanFee]?.includes('10%'), `${code} artisan fee copy missing 10%`);
    assert.ok(dict[artisanFee]?.includes('7%'), `${code} artisan fee copy missing 7% Pro rate`);
  }
});
