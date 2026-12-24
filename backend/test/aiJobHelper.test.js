process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
for (const key of [
  'AI_JOB_HELPER_PROVIDER', 'AI_JOB_HELPER_API_KEY', 'AI_JOB_HELPER_MODEL',
  'AI_JOB_HELPER_API_URL', 'AI_JOB_HELPER_ALLOW_BYOK',
  'AI_JOB_HELPER_RATE_LIMIT_PER_HOUR', 'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
]) delete process.env[key];

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Helper = require('../src/services/aiJobHelper');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'client2@example.com' },
};

let db; let server; let base;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Helper._resetForTests();
  for (const key of [
    'AI_JOB_HELPER_PROVIDER', 'AI_JOB_HELPER_API_KEY', 'AI_JOB_HELPER_MODEL',
    'AI_JOB_HELPER_API_URL', 'AI_JOB_HELPER_ALLOW_BYOK',
    'AI_JOB_HELPER_RATE_LIMIT_PER_HOUR',
  ]) delete process.env[key];
  db.seed('users/client1', { uid: 'client1', role: 'client' });
  db.seed('users/client2', { uid: 'client2', role: 'client' });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/job-helper', require('../src/routes/jobHelper'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code,
  }));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function call(method, pathName, token, body, headers = {}) {
  const res = await fetch(`${base}${pathName}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const jobCount = () => [...db.store.keys()].filter((k) => /^jobs\/[^/]+$/.test(k)).length;

function settledJob(id, overrides = {}) {
  db.seed(`jobs/${id}`, {
    clientId: 'someone', artisanId: 'artisanX', trade: 'Plumbers',
    status: 'completed', escrowStatus: 'RELEASED', mode: 'match',
    budget: 10000, locked_job_value: 10000,
    location: 'Life Camp (Abuja)',
    completedAt: new Date('2026-01-15T10:00:00Z'),
    ...overrides,
  });
}

test('rule fallback suggests the trade in each language (en/ha/yo/ig/pcm), labelled no-AI, never posts', async () => {
  seed();
  const samples = [
    ['en', 'My kitchen sink pipe is leaking and the tap will not stop dripping, please fix it today'],
    ['ha', 'Ruwa yana zuba daga bututun ruwa a sinkin kicin, ina bukatar gyara yau da gaggawa'],
    ['yo', 'Omi n jo lati paipu omi ni sinki idana mi, mo nilo iranlowo loni pajawiri'],
    ['ig', 'Mmiri na-agbapụta site na ọkpọkọ mmiri na sink kichin, biko dozie ya taa ngwa ngwa'],
    ['pcm', 'Abeg my kitchen pipe dey leak, water dey pour for sink, I need plumber sharp sharp today'],
  ];
  for (const [lang, description] of samples) {
    const res = await call('POST', '/api/job-helper/draft', 'tok-client', { description, city: 'Abuja' });
    assert.equal(res.status, 200, `${lang}: ${JSON.stringify(res.json)}`);
    const data = res.json.data;
    assert.equal(data.source, 'rule_based', lang);
    assert.match(data.source_label, /no AI/i, lang);
    assert.equal(data.ai.used, false, lang);
    assert.equal(data.ai.fallback_reason, 'ai_not_configured', lang);
    assert.equal(data.draft.trade, 'Plumbers', lang);
    assert.equal(data.language.code, lang, `${lang} detected as ${data.language.code}`);
    assert.equal(data.draft.urgency, 'Today', lang);
    assert.ok(data.draft.title.length > 0, lang);
    assert.ok(data.draft.clarifying_questions.length >= 1, lang);
    assert.equal(data.never_auto_posts, true, lang);
    assert.equal(data.requires_confirmation, true, lang);
    // No settled jobs seeded: guidance omitted, no invented price.
    assert.equal(data.price_guidance.available, false, lang);
    assert.equal(data.price_guidance.reason, 'insufficient_data', lang);
    assert.equal(data.price_guidance.median, undefined, lang);
  }
  assert.equal(jobCount(), 0, 'helper must never create a job');
});

test('rule fallback: other trades, unknown trade is honest null, input caps', async () => {
  seed();
  let res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'Wetin happen be say my motor don spoil, car no start, I need mechanic abeg',
  });
  assert.equal(res.json.data.draft.trade, 'Mechanics');

  res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'Something is wrong in my house and I need help with it please',
  });
  assert.equal(res.json.data.draft.trade, null);
  assert.equal(res.json.data.draft.trade_confidence, 'none');
  assert.equal(res.json.data.price_guidance.reason, 'no_trade');
  assert.ok(res.json.data.warnings.some((w) => w.code === 'TRADE_NOT_SUGGESTED'));

  res = await call('POST', '/api/job-helper/draft', 'tok-client', { description: 'short' });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'DESCRIPTION_TOO_SHORT');

  res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'leaking pipe '.repeat(200),
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'DESCRIPTION_TOO_LONG');

  res = await call('POST', '/api/job-helper/draft', null, {
    description: 'My kitchen sink pipe is leaking badly today',
  });
  assert.equal(res.status, 401);
  assert.equal(jobCount(), 0);
});

test('contact details are scrubbed from the draft with a warning', async () => {
  seed();
  const res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My tap is leaking, call me on 0803 123 4567 or +234 803 123 4567, '
      + 'email ada@example.com or wa.me/2348031234567 please',
  });
  assert.equal(res.status, 200);
  const { draft, warnings } = res.json.data;
  assert.doesNotMatch(draft.description, /0803|ada@example|wa\.me/);
  assert.match(draft.description, /\[phone removed\]/);
  assert.ok(warnings.some((w) => w.code === 'CONTACT_DETAILS_REMOVED'));
  assert.equal(jobCount(), 0);
});

test('price stats math: median, quartiles, IQR over settled amounts only', () => {
  // ₦10k, 12k, 15k, 20k, 30k -> median 15k, q1 12k, q3 20k, IQR 8k.
  const stats = Helper.summarizeAmounts([1000000, 1200000, 1500000, 2000000, 3000000]);
  assert.equal(stats.sample_size, 5);
  assert.equal(stats.median.naira, 15000);
  assert.equal(stats.q1.naira, 12000);
  assert.equal(stats.q3.naira, 20000);
  assert.equal(stats.iqr.naira, 8000);
  // Even sample interpolates: 10,20,30,40 -> median 25, q1 17.5, q3 32.5.
  const even = Helper.summarizeAmounts([1000, 2000, 3000, 4000]);
  assert.equal(even.median.kobo, 2500);
  assert.equal(even.q1.kobo, 1750);
  assert.equal(even.q3.kobo, 3250);
});

test('price guidance: thresholds, city widening, exclusions, mixed sources, period', async () => {
  seed();
  // 4 settled Abuja plumber jobs: below the sample floor of 5.
  [10000, 12000, 15000, 20000].forEach((amount, i) => settledJob(`p${i}`, {
    budget: amount, locked_job_value: amount,
    completedAt: new Date(`2026-0${i + 1}-15T10:00:00Z`),
  }));
  let res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen sink pipe is leaking and needs a plumber today',
    city: 'Abuja',
  });
  let guidance = res.json.data.price_guidance;
  assert.equal(guidance.available, false);
  assert.equal(guidance.sample_size, 4);
  assert.equal(guidance.median, undefined);

  // 5th settled job (catalogue) reaches the floor; sources now mixed.
  settledJob('p4', {
    budget: 30000, locked_job_value: 30000, mode: 'catalogue',
    catalogueServiceId: 'svc1', catalogueCity: 'Abuja',
    completedAt: new Date('2026-05-15T10:00:00Z'),
  });
  // Excluded rows that must not move the stats: refunded, cancelled,
  // disputed-refund, held-not-settled, quote target with no locked price,
  // and a different trade.
  settledJob('x1', { status: 'refunded', escrowStatus: 'REFUNDED', budget: 999999, locked_job_value: 999999 });
  settledJob('x2', { status: 'cancelled', escrowStatus: 'REFUNDED', budget: 999999, locked_job_value: 999999 });
  settledJob('x3', { escrowStatus: 'REFUNDED', disputeStatus: 'resolved_refund', budget: 999999, locked_job_value: 999999 });
  settledJob('x4', { status: 'matched', escrowStatus: 'HELD', budget: 999999, locked_job_value: 999999 });
  settledJob('x5', { mode: 'quotes', budget: 999999, locked_job_value: null });
  settledJob('x6', { trade: 'Electricians', budget: 999999, locked_job_value: 999999 });

  res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen sink pipe is leaking and needs a plumber today',
    city: 'Abuja',
  });
  guidance = res.json.data.price_guidance;
  assert.equal(guidance.available, true, JSON.stringify(guidance));
  assert.equal(guidance.scope, 'trade_and_city');
  assert.equal(guidance.sample_size, 5);
  assert.equal(guidance.median.naira, 15000);
  assert.equal(guidance.q1.naira, 12000);
  assert.equal(guidance.q3.naira, 20000);
  assert.equal(guidance.period.from, '2026-01-15');
  assert.equal(guidance.period.to, '2026-05-15');
  assert.equal(guidance.mixed_sources, true);
  assert.equal(guidance.source_breakdown.catalogue, 1);
  assert.equal(guidance.source_breakdown.match, 4);
  assert.match(guidance.note, /catalogue/i);

  // City with no sample widens to trade-only, labelled as widened.
  res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen sink pipe is leaking and needs a plumber today',
    city: 'Lagos',
  });
  guidance = res.json.data.price_guidance;
  assert.equal(guidance.available, true);
  assert.equal(guidance.scope, 'trade_all_cities');
  assert.equal(guidance.widened_from_city, true);
  assert.equal(guidance.city_sample_size, 0);
  assert.match(guidance.note, /widened/i);
  assert.equal(jobCount(), 11, 'only the seeded jobs exist; helper created none');
});

test('mocked AI provider success: labelled AI, price fields dropped, contact scrubbed', async () => {
  seed();
  process.env.AI_JOB_HELPER_PROVIDER = 'openai';
  process.env.AI_JOB_HELPER_API_KEY = 'server-side-test-key';
  process.env.AI_JOB_HELPER_MODEL = 'test-model';
  Helper._setProviderForTests(async () => ({
    trade: 'Plumber', // legacy alias normalizes to canonical
    title: 'Fix leaking kitchen tap',
    description: 'The kitchen tap leaks constantly. Call 08031234567 for access.',
    urgency: 'Today',
    language: 'en',
    clarifying_questions: ['When did the leak start?'],
    price: 50000, budget: 50000, estimated_cost: '₦50,000',
  }));
  const res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen tap has been leaking for two days now',
    city: 'Abuja',
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const data = res.json.data;
  assert.equal(data.source, 'ai');
  assert.equal(data.ai.used, true);
  assert.equal(data.ai.byok_used, false);
  assert.equal(data.draft.trade, 'Plumbers');
  assert.doesNotMatch(JSON.stringify(data.draft), /50000|50,000|08031234567/);
  assert.equal(jobCount(), 0);
});

test('mocked AI provider failure and invalid output fall back honestly', async () => {
  seed();
  process.env.AI_JOB_HELPER_PROVIDER = 'gemini';
  process.env.AI_JOB_HELPER_API_KEY = 'server-side-test-key';
  process.env.AI_JOB_HELPER_MODEL = 'test-model';
  Helper._setProviderForTests(async () => { throw new Error('provider exploded'); });
  let res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen sink pipe is leaking and needs a plumber today',
  });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.source, 'rule_based');
  assert.match(res.json.data.source_label, /no AI/i);
  assert.equal(res.json.data.ai.fallback_reason, 'ai_provider_failed');
  assert.match(res.json.data.ai.fallback_note, /smart suggestion \(no AI\)/i);
  assert.equal(res.json.data.draft.trade, 'Plumbers');

  Helper._setProviderForTests(async () => ({ nonsense: true }));
  res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen sink pipe is leaking and needs a plumber today',
  });
  assert.equal(res.json.data.source, 'rule_based');
  assert.equal(res.json.data.ai.fallback_reason, 'ai_invalid_output');
  assert.equal(jobCount(), 0);
});

test('BYOK: key used for the provider call only — never stored, logged, or returned', async () => {
  seed();
  const byokKey = 'byok-secret-key-1234567890';
  const seen = [];
  Helper._setFetchForTests(async (url, options) => {
    seen.push({ url, headers: options.headers, body: options.body });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              trade: 'Plumbers',
              title: 'Fix leaking pipe',
              description: 'The kitchen pipe leaks under the sink.',
              urgency: 'Today',
              language: 'en',
              clarifying_questions: [],
            }),
          },
        }],
      }),
    };
  });
  const logs = [];
  const origLog = console.log; const origWarn = console.warn; const origError = console.error;
  console.log = (...a) => logs.push(a.join(' '));
  console.warn = (...a) => logs.push(a.join(' '));
  console.error = (...a) => logs.push(a.join(' '));
  let res;
  try {
    res = await call('POST', '/api/job-helper/draft', 'tok-client', {
      description: 'My kitchen pipe is leaking under the sink, call 08031234567',
      city: 'Abuja',
    }, {
      'x-artiva-ai-provider': 'openai',
      'x-artiva-ai-key': byokKey,
      'x-artiva-ai-model': 'user-model',
    });
  } finally {
    console.log = origLog; console.warn = origWarn; console.error = origError;
  }
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.data.source, 'ai');
  assert.equal(res.json.data.ai.byok_used, true);
  // The key reached the provider Authorization header, and the provider
  // only ever saw scrubbed text (no phone number in the prompt).
  assert.equal(seen.length, 1);
  assert.equal(seen[0].headers.Authorization, `Bearer ${byokKey}`);
  assert.doesNotMatch(seen[0].body, /08031234567/);
  // …and appears nowhere else: not in the response, logs, or the database.
  assert.doesNotMatch(JSON.stringify(res.json), new RegExp(byokKey));
  assert.doesNotMatch(logs.join('\n'), new RegExp(byokKey));
  assert.doesNotMatch(JSON.stringify([...db.store.values()]), new RegExp(byokKey));
  assert.equal(jobCount(), 0);

  // BYOK disabled by the owner: honest fallback, provider never called.
  process.env.AI_JOB_HELPER_ALLOW_BYOK = 'false';
  seen.length = 0;
  res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen pipe is leaking under the sink today',
  }, {
    'x-artiva-ai-provider': 'openai',
    'x-artiva-ai-key': byokKey,
    'x-artiva-ai-model': 'user-model',
  });
  assert.equal(res.json.data.source, 'rule_based');
  assert.equal(res.json.data.ai.fallback_reason, 'byok_disabled');
  assert.equal(seen.length, 0);

  // Unknown BYOK provider is a validation error, not a silent fallback.
  delete process.env.AI_JOB_HELPER_ALLOW_BYOK;
  res = await call('POST', '/api/job-helper/draft', 'tok-client', {
    description: 'My kitchen pipe is leaking under the sink today',
  }, {
    'x-artiva-ai-provider': 'not-a-provider',
    'x-artiva-ai-key': byokKey,
    'x-artiva-ai-model': 'user-model',
  });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_AI_PROVIDER');
});

test('rate limit per user/IP; status endpoint exposes no key', async () => {
  seed();
  process.env.AI_JOB_HELPER_RATE_LIMIT_PER_HOUR = '3';
  process.env.AI_JOB_HELPER_PROVIDER = 'openai';
  process.env.AI_JOB_HELPER_API_KEY = 'server-side-test-key';
  process.env.AI_JOB_HELPER_MODEL = 'test-model';
  // Mocked provider: no live provider call is ever made in tests.
  Helper._setProviderForTests(async () => ({
    trade: 'Plumbers', title: 'Fix leaking pipe',
    description: 'The kitchen pipe leaks under the sink.',
    urgency: 'Today', language: 'en', clarifying_questions: [],
  }));

  const status = await call('GET', '/api/job-helper/status', 'tok-client');
  assert.equal(status.status, 200);
  assert.equal(status.json.data.ai_configured, true);
  assert.equal(status.json.data.provider, 'openai');
  assert.equal(status.json.data.fallback_available, true);
  assert.doesNotMatch(JSON.stringify(status.json), /server-side-test-key/);

  const body = { description: 'My kitchen sink pipe is leaking and needs a plumber today' };
  for (let i = 0; i < 3; i += 1) {
    const res = await call('POST', '/api/job-helper/draft', 'tok-client', body);
    assert.equal(res.status, 200, `request ${i + 1}`);
  }
  const limited = await call('POST', '/api/job-helper/draft', 'tok-client', body);
  assert.equal(limited.status, 429);
  assert.equal(limited.json.code, 'AI_JOB_HELPER_RATE_LIMITED');
  // Same IP bucket also limits a different user from this address.
  const limited2 = await call('POST', '/api/job-helper/draft', 'tok-client2', body);
  assert.equal(limited2.status, 429);
  assert.equal(jobCount(), 0);
});
