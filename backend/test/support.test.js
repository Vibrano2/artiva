process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
delete process.env.WHATSAPP_ACCESS_TOKEN;
delete process.env.WHATSAPP_PHONE_NUMBER_ID;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const Notifications = require('../src/services/notifications');
const Support = require('../src/services/support');

const USERS = {
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'artisan1' },
};

let db; let server; let base;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  Notifications._resetForTests();
  delete process.env.WHATSAPP_ACCESS_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  db.seed('users/client1', { uid: 'client1', role: 'client', first_name: 'Ada', phone: '+2348099999999' });
  db.seed('users/client2', { uid: 'client2', role: 'client', first_name: 'Grace' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', first_name: 'Admin' });
  db.seed('users/artisan1', { uid: 'artisan1', role: 'artisan', first_name: 'Tunde' });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'artisan1', trade: 'Plumbing',
    status: 'matched', escrowStatus: 'HELD', createdAt: new Date(),
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json());
  app.use('/api/support', require('../src/routes/support').supportRouter);
  app.use('/api/help', require('../src/routes/support').helpRouter);
  app.use('/api/admin', require('../src/routes/admin'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({
    success: false, error: err.message, code: err.code,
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const notificationsTo = (uid, type) => [...db.store.entries()]
  .filter(([p]) => p.startsWith('notifications/'))
  .map(([, v]) => v)
  .filter((v) => v.recipient_uid === uid && (!type || v.type === type));

const ticketBody = (overrides = {}) => ({
  category: 'payment_escrow',
  subject: 'Payment held but artisan has not come',
  message: 'I paid two days ago and nobody has contacted me about the job.',
  ...overrides,
});

test('guest creates a ticket: SUP reference, signed token, admin notified in-app', async () => {
  seed();
  const res = await call('POST', '/api/support/tickets', null,
    ticketBody({ name: 'Guest Ada', email: 'guest@example.com' }));
  assert.equal(res.status, 201);
  const { ticket, guest_token, messages } = res.json.data;
  assert.match(ticket.reference, /^SUP-[A-Z2-9]{6}$/);
  assert.equal(ticket.status, 'open');
  assert.equal(ticket.requester.type, 'guest');
  assert.ok(guest_token);
  assert.equal(messages.length, 1);
  assert.equal(notificationsTo('admin1', 'support_ticket_admin').length, 1);
});

test('guest validation: contact required, bad email/phone rejected, honeypot creates nothing', async () => {
  seed();
  let res = await call('POST', '/api/support/tickets', null, ticketBody());
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'CONTACT_REQUIRED');

  res = await call('POST', '/api/support/tickets', null, ticketBody({ email: 'not-an-email' }));
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_EMAIL');

  res = await call('POST', '/api/support/tickets', null, ticketBody({ phone: '12345' }));
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'INVALID_PHONE');

  res = await call('POST', '/api/support/tickets', null,
    ticketBody({ email: 'bot@example.com', website: 'http://spam.example' }));
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'SUBMISSION_REJECTED');
  const tickets = [...db.store.keys()].filter((p) => p.startsWith('supportTickets/'));
  assert.equal(tickets.length, 0);
});

test('guest throttle: 5 tickets/hour per contact, 6th is 429', async () => {
  seed();
  for (let i = 0; i < 5; i++) {
    const res = await call('POST', '/api/support/tickets', null,
      ticketBody({ email: 'heavy@example.com', subject: `Question number ${i}` }));
    assert.equal(res.status, 201, `ticket ${i}`);
  }
  const res = await call('POST', '/api/support/tickets', null,
    ticketBody({ email: 'heavy@example.com', subject: 'One too many' }));
  assert.equal(res.status, 429);
  assert.equal(res.json.code, 'TICKET_RATE_LIMITED');
  // A different contact is unaffected.
  const other = await call('POST', '/api/support/tickets', null,
    ticketBody({ email: 'someone-else@example.com' }));
  assert.equal(other.status, 201);
});

test('signed-in ticket: job link validated to participants only', async () => {
  seed();
  let res = await call('POST', '/api/support/tickets', 'tok-client', ticketBody({ job_id: 'job1' }));
  assert.equal(res.status, 201);
  assert.equal(res.json.data.ticket.job_id, 'job1');
  assert.equal(res.json.data.guest_token, undefined);

  res = await call('POST', '/api/support/tickets', 'tok-client2', ticketBody({ job_id: 'job1' }));
  assert.equal(res.status, 403);

  res = await call('POST', '/api/support/tickets', 'tok-client', ticketBody({ job_id: 'nope' }));
  assert.equal(res.status, 404);

  // Guests cannot link jobs.
  res = await call('POST', '/api/support/tickets', null,
    ticketBody({ email: 'g@example.com', job_id: 'job1' }));
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'JOB_LINK_REQUIRES_AUTH');
});

test('own-only isolation: other users cannot read/reply/close a ticket', async () => {
  seed();
  const created = await call('POST', '/api/support/tickets', 'tok-client', ticketBody());
  const id = created.json.data.ticket.id;

  for (const [method, path, body] of [
    ['GET', `/api/support/tickets/${id}`, undefined],
    ['POST', `/api/support/tickets/${id}/reply`, { message: 'Not my ticket reply' }],
    ['POST', `/api/support/tickets/${id}/close`, {}],
  ]) {
    const res = await call(method, path, 'tok-client2', body);
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  const mine = await call('GET', '/api/support/tickets', 'tok-client');
  assert.equal(mine.json.count, 1);
  const theirs = await call('GET', '/api/support/tickets', 'tok-client2');
  assert.equal(theirs.json.count, 0);
});

test('guest token access: read, reply, close, reopen; tampered/expired tokens rejected', async () => {
  seed();
  const created = await call('POST', '/api/support/tickets', null,
    ticketBody({ name: 'Guest', phone: '0803 000 0000' }));
  const token = created.json.data.guest_token;

  let res = await call('GET', `/api/support/guest/${token}`);
  assert.equal(res.status, 200);
  assert.equal(res.json.data.messages.length, 1);

  res = await call('POST', `/api/support/guest/${token}/reply`, null,
    { message: 'Adding more detail about the payment.' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.ticket.status, 'pending_admin');
  assert.equal(res.json.data.messages.length, 2);
  assert.ok(notificationsTo('admin1', 'support_reply_admin').length >= 1);

  res = await call('POST', `/api/support/guest/${token}/close`, null, {});
  assert.equal(res.json.data.ticket.status, 'closed');
  res = await call('POST', `/api/support/guest/${token}/reply`, null, { message: 'hello again' });
  assert.equal(res.status, 409);
  res = await call('POST', `/api/support/guest/${token}/reopen`, null, {});
  assert.equal(res.json.data.ticket.status, 'open');

  const tampered = `${token.slice(0, -2)}xx`;
  res = await call('GET', `/api/support/guest/${tampered}`);
  assert.equal(res.status, 404);

  const expired = Support._makeGuestToken(created.json.data.ticket.id, Date.now() - 1000);
  res = await call('GET', `/api/support/guest/${expired}`);
  assert.equal(res.status, 410);
});

test('admin queue oldest-first, reply notifies user, status/priority/assign + audit', async () => {
  seed();
  const first = await call('POST', '/api/support/tickets', 'tok-client',
    ticketBody({ subject: 'First ticket subject' }));
  // Backdate the second ticket so ordering is by createdAt, not insertion.
  const second = await call('POST', '/api/support/tickets', 'tok-client2',
    ticketBody({ subject: 'Second ticket subject' }));
  const secondId = second.json.data.ticket.id;
  db.store.get(`supportTickets/${secondId}`).createdAt = new Date(Date.now() - 60 * 60 * 1000);

  let res = await call('GET', '/api/admin/support', 'tok-admin');
  assert.equal(res.status, 200);
  assert.equal(res.json.data.tickets[0].id, secondId); // oldest first
  assert.equal(res.json.data.counts.open, 2);

  res = await call('GET', '/api/admin/support', 'tok-client');
  assert.equal(res.status, 403);

  const firstId = first.json.data.ticket.id;
  res = await call('POST', `/api/admin/support/${firstId}/reply`, 'tok-admin',
    { message: 'We are checking with the artisan now.' });
  assert.equal(res.status, 200);
  assert.equal(res.json.data.ticket.status, 'pending_user');
  assert.equal(res.json.data.ticket.assigned_to, 'admin1'); // auto-assign on reply
  // In-app notification to the user (WhatsApp unconfigured = honest skip).
  assert.equal(notificationsTo('client1', 'support_reply').length, 1);
  assert.equal(res.json.data.notification_status, 'skipped-unconfigured');

  res = await call('PATCH', `/api/admin/support/${firstId}`, 'tok-admin',
    { status: 'resolved', priority: 'high', assigned_to: '' });
  assert.equal(res.json.data.ticket.status, 'resolved');
  assert.equal(res.json.data.ticket.priority, 'high');
  assert.equal(res.json.data.ticket.assigned_to, null);

  res = await call('PATCH', `/api/admin/support/${firstId}`, 'tok-admin',
    { assigned_to: 'client1' });
  assert.equal(res.status, 400); // assignee must be an admin

  const detail = await call('GET', `/api/admin/support/${firstId}`, 'tok-admin');
  const actions = detail.json.data.audit_log.map((e) => e.action);
  assert.deepEqual(actions, ['created', 'admin_reply', 'admin_update']);
});

test('internal notes are admin-only: never in user or guest views', async () => {
  seed();
  const created = await call('POST', '/api/support/tickets', 'tok-client', ticketBody());
  const id = created.json.data.ticket.id;
  const guest = await call('POST', '/api/support/tickets', null,
    ticketBody({ email: 'g2@example.com' }));
  const guestId = guest.json.data.ticket.id;

  await call('POST', `/api/admin/support/${id}/note`, 'tok-admin',
    { message: 'Internal: check Paystack reference before replying.' });
  await call('POST', `/api/admin/support/${guestId}/note`, 'tok-admin',
    { message: 'Internal guest note.' });

  const userView = await call('GET', `/api/support/tickets/${id}`, 'tok-client');
  assert.equal(userView.json.data.messages.length, 1);
  assert.ok(!JSON.stringify(userView.json).includes('Internal'));

  const guestView = await call('GET', `/api/support/guest/${guest.json.data.guest_token}`);
  assert.ok(!JSON.stringify(guestView.json).includes('Internal'));

  const adminView = await call('GET', `/api/admin/support/${id}`, 'tok-admin');
  assert.equal(adminView.json.data.messages.length, 2);
  assert.equal(adminView.json.data.messages[1].internal, true);
});

test('notification dedupe: same admin reply message never double-notifies', async () => {
  seed();
  const created = await call('POST', '/api/support/tickets', 'tok-client', ticketBody());
  const id = created.json.data.ticket.id;
  const ticket = db.store.get(`supportTickets/${id}`);

  // Simulate a retry/replay of the same reply notification.
  const first = await Notifications.notifyUser({
    uid: 'client1', event: 'support_reply', message: 'Support replied.',
    entityId: id, dedupeState: 'message_msgX', reference: ticket.reference,
  });
  const second = await Notifications.notifyUser({
    uid: 'client1', event: 'support_reply', message: 'Support replied.',
    entityId: id, dedupeState: 'message_msgX', reference: ticket.reference,
  });
  assert.equal(first.status, 'skipped-unconfigured');
  assert.equal(second.status, 'deduped');
  assert.equal(notificationsTo('client1', 'support_reply').length, 1);
  // Template params match docs/WHATSAPP_TEMPLATES.md artiva_support_reply.
  assert.equal(Notifications.templateNameFor('support_reply'), 'artiva_support_reply');
  const params = Notifications.templateParams('support_reply', { name: 'Ada', reference: 'SUP-ABC234' });
  assert.deepEqual(params, ['Ada', 'SUP-ABC234', 'https://artiva.example']);
});

test('user reply on resolved ticket reopens to pending_admin; close/reopen cycle', async () => {
  seed();
  const created = await call('POST', '/api/support/tickets', 'tok-client', ticketBody());
  const id = created.json.data.ticket.id;
  await call('PATCH', `/api/admin/support/${id}`, 'tok-admin', { status: 'resolved' });

  let res = await call('POST', `/api/support/tickets/${id}/reply`, 'tok-client',
    { message: 'It is still not fixed, please look again.' });
  assert.equal(res.json.data.ticket.status, 'pending_admin');

  res = await call('POST', `/api/support/tickets/${id}/close`, 'tok-client', {});
  assert.equal(res.json.data.ticket.status, 'closed');
  res = await call('POST', `/api/support/tickets/${id}/reopen`, 'tok-client', {});
  assert.equal(res.json.data.ticket.status, 'open');
});

test('help centre: seed is idempotent, published, searchable, categories listed', async () => {
  seed();
  // Public list auto-seeds on first run.
  let res = await call('GET', '/api/help/articles');
  assert.equal(res.status, 200);
  assert.equal(res.json.count, Support.SEED_ARTICLES.length);
  assert.ok(res.json.count >= 12);
  assert.ok(res.json.data.articles.every((a) => a.published));

  // Explicit re-seed creates nothing and does not overwrite edits.
  await call('PATCH', '/api/admin/help/articles/how-escrow-payment-works', 'tok-admin',
    { title: 'Edited escrow title' });
  res = await call('POST', '/api/admin/help/seed', 'tok-admin', {});
  assert.equal(res.json.data.created.length, 0);
  const detail = await call('GET', '/api/help/articles/how-escrow-payment-works');
  assert.equal(detail.json.data.article.title, 'Edited escrow title');

  // Search + category filter.
  res = await call('GET', '/api/help/articles?search=dispute%20freeze');
  assert.ok(res.json.data.articles.some((a) => a.slug === 'disputes-and-refunds'));
  res = await call('GET', '/api/help/articles?category=safety');
  assert.ok(res.json.data.articles.every((a) => a.category === 'safety'));
  assert.ok(res.json.count >= 1);

  res = await call('GET', '/api/help/categories');
  assert.ok(res.json.data.categories.some((c) => c.category === 'payments_escrow'));
});

test('help i18n: translation used when present, English fallback otherwise', async () => {
  seed();
  await Support.seedArticles('admin1');
  // No Hausa yet -> English fallback, honestly reported.
  let res = await call('GET', '/api/help/articles/how-escrow-payment-works?lang=ha');
  assert.equal(res.json.data.article.language, 'en');
  assert.equal(res.json.data.article.requested_language, 'ha');

  await call('PATCH', '/api/admin/help/articles/how-escrow-payment-works', 'tok-admin', {
    translations: { ha: { title: 'Yadda ajiyar kuɗi ke aiki', body: 'Bayani a Hausa.' } },
  });
  res = await call('GET', '/api/help/articles/how-escrow-payment-works?lang=ha');
  assert.equal(res.json.data.article.language, 'ha');
  assert.equal(res.json.data.article.title, 'Yadda ajiyar kuɗi ke aiki');
  // English still intact.
  res = await call('GET', '/api/help/articles/how-escrow-payment-works?lang=en');
  assert.match(res.json.data.article.title, /escrow/i);
});

test('help admin CRUD: draft hidden publicly, slug immutable, delete works', async () => {
  seed();
  let res = await call('POST', '/api/admin/help/articles', 'tok-admin', {
    slug: 'new-draft-article', category: 'support',
    title: 'Draft title', body: 'Draft body text.', published: false,
  });
  assert.equal(res.status, 201);
  res = await call('GET', '/api/help/articles/new-draft-article');
  assert.equal(res.status, 404); // draft is not public
  res = await call('GET', '/api/admin/help/articles', 'tok-admin');
  assert.ok(res.json.data.articles.some((a) => a.slug === 'new-draft-article'));

  res = await call('PATCH', '/api/admin/help/articles/new-draft-article', 'tok-admin',
    { slug: 'renamed-slug' });
  assert.equal(res.status, 400);
  assert.equal(res.json.code, 'SLUG_IMMUTABLE');

  res = await call('PATCH', '/api/admin/help/articles/new-draft-article', 'tok-admin',
    { published: true });
  assert.equal(res.json.data.article.published, true);
  res = await call('GET', '/api/help/articles/new-draft-article');
  assert.equal(res.status, 200);

  res = await call('POST', '/api/admin/help/articles', 'tok-client', {
    slug: 'nope-article', category: 'support', title: 'Nope', body: 'Nope body.',
  });
  assert.equal(res.status, 403);

  res = await call('DELETE', '/api/admin/help/articles/new-draft-article', 'tok-admin');
  assert.equal(res.json.data.deleted, true);
  res = await call('GET', '/api/help/articles/new-draft-article');
  assert.equal(res.status, 404);
});
