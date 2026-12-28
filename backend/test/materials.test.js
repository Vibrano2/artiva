process.env.NODE_ENV = 'test';
process.env.PAYSTACK_SECRET_KEY = 'sk_test_unit_test_only';
process.env.ADMIN_UID = 'admin1';
process.env.FRONTEND_URL = 'https://artiva.example';
process.env.CRON_SECRET = 'test-cron-secret';
delete process.env.MATERIALS_ORDER_EXPIRY_HOURS;

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');

const fb = require('../src/config/firebase');
const { FakeDb, FakeFieldValue, makeFakeAuth } = require('./fakeFirestore');
const { PaystackService } = require('../src/services/paystack');
const { WalletService } = require('../src/services/wallet');
const Materials = require('../src/services/materials');
const { CronService } = require('../src/services/cron');
const { removeUpload } = require('../src/middleware/upload');

const USERS = {
  'tok-client': { uid: 'client1', email: 'client@example.com' },
  'tok-client2': { uid: 'client2', email: 'other@example.com' },
  'tok-artisan': { uid: 'a1' },
  'tok-artisan2': { uid: 'a2' },
  'tok-admin': { uid: 'admin1', email: 'admin@example.com', admin: true, adminRoles: ['super_admin'] },
};

let db; let server; let base;
let paystackCalls;

function seed() {
  db = new FakeDb();
  fb._setForTests({ db, auth: makeFakeAuth(USERS), FieldValue: FakeFieldValue });
  paystackCalls = { initialize: [], refund: [], verify: [] };
  PaystackService.initializePayment = async (args) => {
    paystackCalls.initialize.push(args);
    return {
      authorization_url: 'https://checkout.paystack.com/fake',
      access_code: 'ac', reference: args.reference,
    };
  };
  PaystackService.refundTransaction = async (args) => {
    paystackCalls.refund.push(args);
    return { status: true, data: { status: 'processed' } };
  };
  PaystackService.verifyTransaction = async (reference) => {
    paystackCalls.verify.push(reference);
    const payment = db.get(`materialsPayments/${reference}`);
    return {
      status: 'success', reference, currency: 'NGN',
      amount: payment ? payment.cashDueKobo : 0, id: 4242,
    };
  };
  db.seed('users/client1', { uid: 'client1', role: 'client', email: 'client@example.com', first_name: 'Ada' });
  db.seed('users/client2', { uid: 'client2', role: 'client', email: 'other@example.com' });
  db.seed('users/admin1', { uid: 'admin1', role: 'admin', email: 'admin@example.com' });
  db.seed('users/a1', { uid: 'a1', role: 'artisan' });
  db.seed('users/a2', { uid: 'a2', role: 'artisan' });
  db.seed('jobs/job1', {
    clientId: 'client1', artisanId: 'a1', status: 'in_progress',
    escrowStatus: 'HELD', escrow_status: 'HELD', paymentReference: 'pay1',
    trade: 'Painters', title: 'Paint flat', budget: 100000, locked_job_value: 100000,
    location_details: '12 Example Street, Life Camp (Abuja)',
    createdAt: new Date(), updatedAt: new Date(),
  });
  db.seed('payments/pay1', {
    reference: 'pay1', jobId: 'job1', clientId: 'client1', artisanId: 'a1',
    jobValue: 100000, amount: 100500, status: 'paid', escrowStatus: 'HELD',
    proformaDisbursedTotal: 0, paidAt: new Date(), createdAt: new Date(),
  });
}

before(async () => {
  seed();
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use('/api/materials', require('../src/routes/materials'));
  app.use('/api/admin', require('../src/routes/admin'));
  app.use('/api/proforma', require('../src/routes/proforma'));
  app.use('/api/payments', require('../src/routes/payments'));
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

async function webhook(reference, amountKobo) {
  const payload = JSON.stringify({
    event: 'charge.success',
    data: {
      reference, status: 'success', currency: 'NGN', amount: amountKobo, id: 777,
      metadata: { kind: 'materials_order' },
    },
  });
  const signature = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
    .update(payload).digest('hex');
  const res = await fetch(`${base}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signature },
    body: payload,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

async function makeSupplierAndItem({ active = true, stock = 'in_stock' } = {}) {
  const supplier = await call('POST', '/api/admin/materials/suppliers', 'tok-admin', {
    name: 'Abuja Building Supplies', city: 'Abuja', areas: ['Life Camp', 'Kado'],
    contact: { contact_name: 'Private Person', phone: '+2348000000000', email: 'supplier@example.com' },
    active,
  });
  assert.equal(supplier.status, 201, JSON.stringify(supplier.json));
  const item = await call('POST', '/api/admin/materials/items', 'tok-admin', {
    name: 'Cement (50kg bag)', category: 'Building', trade: 'Builders', unit: 'bag',
    price_kobo: 950_000, supplier_id: supplier.json.data.supplier.id,
    stock_status: stock, active,
  });
  assert.equal(item.status, 201, JSON.stringify(item.json));
  return { supplier: supplier.json.data.supplier, item: item.json.data.item };
}

const ORDER_BODY = (itemId) => ({
  job_id: 'job1',
  items: [
    { item_id: itemId, quantity: 2 },
    {
      custom: true, name: 'Special paint tint', unit: 'litre', quantity: 1.5,
      unit_price_kobo: 100_000, supplier_name: 'Colour Shop',
    },
  ],
  delivery_fee_kobo: 50_000,
  markup_kobo: 100_000,
  notes: 'Deliver to gate',
});
// subtotal 2*950000 + 1.5*100000 = 2,050,000; +50,000 delivery +100,000 markup
const ORDER_TOTAL = 2_200_000;
const SUPPLIER_PAYABLE = 2_100_000;

async function createOrder(itemId) {
  const res = await call('POST', '/api/materials/orders', 'tok-artisan', ORDER_BODY(itemId));
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return res.json.data.order;
}

async function payOrderCash(orderId, walletKobo = 0) {
  const res = await call('POST', `/api/materials/orders/${orderId}/approve-pay`, 'tok-client', {
    wallet_amount_kobo: walletKobo,
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  if (!res.json.funded) {
    const hook = await webhook(res.json.reference, ORDER_TOTAL - walletKobo);
    assert.equal(hook.json.processed, true, JSON.stringify(hook.json));
  }
  const got = await call('GET', `/api/materials/orders/${orderId}`, 'tok-client');
  assert.equal(got.json.data.order.status, 'paid', JSON.stringify(got.json));
  return { ...res.json, order: got.json.data.order };
}

test('seed examples inactive, browse active only, contact private, admin CRUD + filters', async () => {
  seed();
  assert.equal((await call('POST', '/api/admin/materials/seed-examples', 'tok-client', {})).status, 403);
  const seeded = await call('POST', '/api/admin/materials/seed-examples', 'tok-admin', {});
  assert.equal(seeded.status, 200, JSON.stringify(seeded.json));
  assert.equal(seeded.json.data.created.length, 1 + Materials.EXAMPLE_ITEMS.length);
  assert.equal(seeded.json.data.active, false);
  // Idempotent: second seed creates nothing.
  const again = await call('POST', '/api/admin/materials/seed-examples', 'tok-admin', {});
  assert.equal(again.json.data.created.length, 0);

  // Public browse sees none of the inactive drafts.
  const pub = await call('GET', '/api/materials/items', null);
  assert.equal(pub.json.total, 0);
  const pubSuppliers = await call('GET', '/api/materials/suppliers', null);
  assert.equal(pubSuppliers.json.total, 0);

  // Admin sees drafts flagged as examples.
  const adminItems = await call('GET', '/api/admin/materials/items', 'tok-admin');
  assert.equal(adminItems.json.total, Materials.EXAMPLE_ITEMS.length);
  assert.ok(adminItems.json.data.items.every((i) => i.is_example && !i.active && i.example_note));

  const { supplier, item } = await makeSupplierAndItem();
  const browse = await call('GET', '/api/materials/items?search=cement&city=Abuja', null);
  assert.equal(browse.json.total, 1);
  assert.equal(browse.json.data.items[0].price_kobo, 950_000);
  assert.equal(browse.json.data.items[0].supplier_name, 'Abuja Building Supplies');
  // Private contact never leaks to public/artisan views.
  assert.equal(JSON.stringify(browse.json).includes('Private Person'), false);
  assert.equal(JSON.stringify(browse.json).includes('+2348000000000'), false);
  const suppliers = await call('GET', '/api/materials/suppliers', 'tok-artisan');
  assert.equal(JSON.stringify(suppliers.json).includes('supplier@example.com'), false);
  const adminSuppliers = await call('GET', '/api/admin/materials/suppliers', 'tok-admin');
  assert.equal(adminSuppliers.json.data.suppliers[0].contact.phone, '+2348000000000');

  // Filters + deactivation hides from browse; delete supplier with items refused.
  assert.equal((await call('GET', '/api/materials/items?category=Plumbing', null)).json.total, 0);
  assert.equal((await call('DELETE', `/api/admin/materials/suppliers/${supplier.id}`, 'tok-admin')).status, 409);
  const patched = await call('PATCH', `/api/admin/materials/items/${item.id}`, 'tok-admin', {
    stock_status: 'low_stock', price_kobo: 960_000,
  });
  assert.equal(patched.json.data.item.price_kobo, 960_000);
  assert.equal((await call('GET', `/api/materials/items/${item.id}`, null)).status, 200);
  await call('PATCH', `/api/admin/materials/suppliers/${supplier.id}`, 'tok-admin', { active: false });
  assert.equal((await call('GET', '/api/materials/items', null)).json.total, 0);
  assert.equal((await call('GET', `/api/materials/items/${item.id}`, null)).status, 404);
});

test('order build guards, snapshot math, markup cap, duplicate open order', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  // Wrong artisan / client cannot build.
  assert.equal((await call('POST', '/api/materials/orders', 'tok-artisan2', ORDER_BODY(item.id))).status, 403);
  assert.equal((await call('POST', '/api/materials/orders', 'tok-client', ORDER_BODY(item.id))).status, 403);
  // Custom line needs supplier name; markup capped at 20% of subtotal.
  const noSupplier = ORDER_BODY(item.id);
  delete noSupplier.items[1].supplier_name;
  assert.equal((await call('POST', '/api/materials/orders', 'tok-artisan', noSupplier)).status, 400);
  const bigMarkup = { ...ORDER_BODY(item.id), markup_kobo: 500_000 };
  const markupRes = await call('POST', '/api/materials/orders', 'tok-artisan', bigMarkup);
  assert.equal(markupRes.status, 400);
  assert.equal(markupRes.json.code, 'MARKUP_TOO_HIGH');

  const order = await createOrder(item.id);
  assert.equal(order.status, 'pending_approval');
  assert.equal(order.subtotal_kobo, 2_050_000);
  assert.equal(order.delivery_fee_kobo, 50_000);
  assert.equal(order.markup_kobo, 100_000);
  assert.equal(order.supplier_payable_kobo, SUPPLIER_PAYABLE);
  assert.equal(order.total_kobo, ORDER_TOTAL);
  assert.equal(order.delivery_address, '12 Example Street, Life Camp (Abuja)');
  assert.equal(order.lines[0].custom, false);
  assert.equal(order.lines[1].custom, true);
  assert.equal(order.lines[1].line_total_kobo, 150_000);
  assert.equal(order.promo_applicable, false);

  // Snapshot: later price change does not alter the order.
  await call('PATCH', `/api/admin/materials/items/${item.id}`, 'tok-admin', { price_kobo: 1_200_000 });
  const reread = await call('GET', `/api/materials/orders/${order.id}`, 'tok-client');
  assert.equal(reread.json.data.order.lines[0].unit_price_kobo, 950_000);
  assert.equal(reread.json.data.order.total_kobo, ORDER_TOTAL);

  // Second open order on same job refused.
  const dup = await call('POST', '/api/materials/orders', 'tok-artisan', ORDER_BODY(item.id));
  assert.equal(dup.status, 409);
  assert.equal(dup.json.code, 'ORDER_ALREADY_OPEN');

  // Unfunded job cannot take an order.
  seed();
  const { item: item2 } = await makeSupplierAndItem();
  db.seed('jobs/job1', { ...db.get('jobs/job1'), escrowStatus: 'unfunded', status: 'matched' });
  const unfunded = await call('POST', '/api/materials/orders', 'tok-artisan', ORDER_BODY(item2.id));
  assert.equal(unfunded.status, 409);
  assert.equal(unfunded.json.code, 'JOB_NOT_ACTIVE_FUNDED');

  // Out-of-stock item cannot be ordered.
  seed();
  const { item: oos } = await makeSupplierAndItem({ stock: 'out_of_stock' });
  const oosRes = await call('POST', '/api/materials/orders', 'tok-artisan', ORDER_BODY(oos.id));
  assert.equal(oosRes.status, 409);
  assert.equal(oosRes.json.code, 'ITEM_OUT_OF_STOCK');
});

test('approve+pay: self-approval blocked, promo rejected, wallet+cash webhook idempotent', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  const order = await createOrder(item.id);
  await WalletService.grantCredit({
    uid: 'client1', amountKobo: 700_000, reason: 'test credit', source: 'admin_grant',
  });

  assert.equal((await call('POST', `/api/materials/orders/${order.id}/approve-pay`, 'tok-artisan', {})).status, 403);
  assert.equal((await call('POST', `/api/materials/orders/${order.id}/approve-pay`, 'tok-client2', {})).status, 403);
  const promo = await call('POST', `/api/materials/orders/${order.id}/approve-pay`, 'tok-client', {
    promo_code: 'SAVE10',
  });
  assert.equal(promo.status, 400);
  assert.equal(promo.json.code, 'PROMO_NOT_APPLICABLE');

  const checkout = await call('POST', `/api/materials/orders/${order.id}/approve-pay`, 'tok-client', {
    wallet_amount_kobo: 700_000,
  });
  assert.equal(checkout.status, 200, JSON.stringify(checkout.json));
  assert.equal(checkout.json.funded, false);
  assert.equal(paystackCalls.initialize[0].amountInKobo, ORDER_TOTAL - 700_000);
  assert.match(checkout.json.reference, /^materials_/);
  // Wallet reserved, not yet debited.
  let wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.reserved_kobo, 700_000);
  assert.equal(wallet.available_kobo, 0);

  // Wrong amount webhook does not fund.
  const badHook = await webhook(checkout.json.reference, 100);
  assert.equal(badHook.json.processed, false);
  assert.equal(db.get(`materialsOrders/${order.id}`).status, 'awaiting_payment');

  const hook = await webhook(checkout.json.reference, ORDER_TOTAL - 700_000);
  assert.equal(hook.json.processed, true);
  assert.equal(hook.json.materials_order_id, order.id);
  // Replay is idempotent: wallet debited exactly once.
  const replay = await webhook(checkout.json.reference, ORDER_TOTAL - 700_000);
  assert.equal(replay.json.processed, true);
  assert.equal(replay.json.already_paid, true);
  wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.available_kobo, 0);
  assert.equal(wallet.reserved_kobo, 0);

  const got = await call('GET', `/api/materials/orders/${order.id}`, 'tok-client');
  assert.equal(got.json.data.order.status, 'paid');
  assert.equal(got.json.data.order.wallet_applied_kobo, 700_000);
  assert.equal(got.json.data.order.cash_paid_kobo, ORDER_TOTAL - 700_000);
  // Job escrow untouched by materials money.
  assert.equal(db.get('payments/pay1').escrowStatus, 'HELD');
  assert.equal(db.get('payments/pay1').proformaDisbursedTotal, 0);

  // Verify endpoint replay also idempotent; stranger blocked.
  const verify = await call('GET', `/api/materials/payments/${checkout.json.reference}/verify`, 'tok-client');
  assert.equal(verify.json.data.status, 'success');
  assert.equal((await call('GET', `/api/materials/payments/${checkout.json.reference}/verify`, 'tok-client2')).status, 403);
  // Paying again refused.
  assert.equal((await call('POST', `/api/materials/orders/${order.id}/approve-pay`, 'tok-client', {})).status, 409);
});

test('wallet-only checkout funds immediately; reject and expiry release reservations', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  await WalletService.grantCredit({
    uid: 'client1', amountKobo: ORDER_TOTAL, reason: 'test credit', source: 'admin_grant',
  });
  const order = await createOrder(item.id);
  const paid = await call('POST', `/api/materials/orders/${order.id}/approve-pay`, 'tok-client', {
    use_wallet: true,
  });
  assert.equal(paid.json.funded, true, JSON.stringify(paid.json));
  assert.equal(paid.json.data.order.status, 'paid');
  assert.equal(paid.json.data.order.funding_source, 'wallet');
  assert.equal(paystackCalls.initialize.length, 0);

  // Reject path: awaiting payment with wallet reservation, then reject.
  seed();
  const { item: item2 } = await makeSupplierAndItem();
  await WalletService.grantCredit({
    uid: 'client1', amountKobo: 500_000, reason: 'test credit', source: 'admin_grant',
  });
  const order2 = await createOrder(item2.id);
  await call('POST', `/api/materials/orders/${order2.id}/approve-pay`, 'tok-client', {
    wallet_amount_kobo: 500_000,
  });
  assert.equal((await WalletService.getWallet('client1')).reserved_kobo, 500_000);
  const rejected = await call('POST', `/api/materials/orders/${order2.id}/reject`, 'tok-client', {
    reason: 'Too expensive',
  });
  assert.equal(rejected.json.data.order.status, 'rejected');
  const wallet = await WalletService.getWallet('client1');
  assert.equal(wallet.reserved_kobo, 0);
  assert.equal(wallet.available_kobo, 500_000);

  // Expiry: unapproved order past deadline expires via cron; no money taken.
  const order3 = await createOrder(item2.id);
  db.seed(`materialsOrders/${order3.id}`, {
    ...db.get(`materialsOrders/${order3.id}`),
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  const cron = await CronService.runMaterialsTasks(new Date());
  assert.equal(cron.expired, 1);
  assert.equal(db.get(`materialsOrders/${order3.id}`).status, 'expired');
  assert.equal((await call('POST', `/api/materials/orders/${order3.id}/approve-pay`, 'tok-client', {})).status, 409);
});

test('no double disbursement: materials order and proforma block each other', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  // Existing proforma blocks order creation.
  db.seed('proformas/pro1', {
    jobId: 'job1', artisanId: 'a1', supplier_name: 'Shop', total_amount: 5000,
    status: 'pending', payoutStatus: 'pending', createdAt: new Date(),
  });
  const blocked = await call('POST', '/api/materials/orders', 'tok-artisan', ORDER_BODY(item.id));
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.code, 'PROFORMA_EXISTS');
  db.seed('proformas/pro1', { ...db.get('proformas/pro1'), status: 'rejected', payoutStatus: 'rejected' });

  const order = await createOrder(item.id);
  await payOrderCash(order.id);

  // Proforma submit blocked while materials order paid.
  db.seed('uploads/up1', {
    path: 'uploads/proforma/abcdef0123456789.jpg', uid: 'a1', jobId: 'job1',
    kind: 'proforma-invoice', createdAt: new Date(),
  });
  const submit = await call('POST', '/api/proforma/submit', 'tok-artisan', {
    job_id: 'job1', supplier_name: 'Shop', total_amount: 5000,
    invoice_document_path: 'uploads/proforma/abcdef0123456789.jpg',
  });
  assert.equal(submit.status, 409, JSON.stringify(submit.json));
  assert.equal(submit.json.code, 'MATERIALS_ORDER_EXISTS');

  // Even a proforma seeded directly cannot be approved/disbursed.
  db.seed('proformas/pro2', {
    jobId: 'job1', artisanId: 'a1', supplier_name: 'Shop', total_amount: 5000,
    status: 'pending', payoutStatus: 'pending', createdAt: new Date(),
    supplierAccount: { accountNumber: '0123456789', bankCode: '001' },
  });
  const approve = await call('POST', '/api/admin/proforma/pro2/approve', 'tok-admin', {});
  assert.equal(approve.status, 409, JSON.stringify(approve.json));
  assert.equal(approve.json.code, 'MATERIALS_ORDER_EXISTS');
  assert.equal(db.get('payments/pay1').proformaDisbursedTotal, 0);
});

test('fulfilment: transitions, delivery code, manual payouts, completion gate', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  const order = await createOrder(item.id);
  const { order: paid } = await payOrderCash(order.id);
  // Delivery code visible to client, never to artisan.
  assert.match(paid.delivery_code, /^\d{6}$/);
  const artisanView = await call('GET', `/api/materials/orders/${order.id}`, 'tok-artisan');
  assert.equal(artisanView.json.data.order.delivery_code, undefined);
  assert.equal(JSON.stringify(artisanView.json).includes('Private Person'), false);

  // Invalid jumps + supplier-contact attestation.
  assert.equal((await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'out_for_delivery',
  })).status, 409);
  const noContact = await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'preparing',
  });
  assert.equal(noContact.status, 400);
  assert.equal(noContact.json.code, 'SUPPLIER_CONTACT_REQUIRED');
  assert.equal((await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-client', {
    to: 'preparing', supplier_contacted: true,
  })).status, 403);

  // Markup payout before delivery refused.
  assert.equal((await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'markup', amount_kobo: 100_000, reference: 'TRF-M1',
  })).status, 409);

  const preparing = await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'preparing', supplier_contacted: true, note: 'Called supplier, confirmed stock',
  });
  assert.equal(preparing.json.data.order.status, 'preparing');
  assert.ok(preparing.json.data.order.supplier_contacted_at);
  // Admin view carries private supplier contact.
  const adminView = await call('GET', `/api/admin/materials/orders/${order.id}`, 'tok-admin');
  assert.equal(adminView.json.data.order.supplier_contacts[0].contact.phone, '+2348000000000');

  await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'out_for_delivery',
  });
  // Wrong code refused; artisan with client code confirms.
  assert.equal((await call('POST', `/api/materials/orders/${order.id}/confirm-delivery`, 'tok-artisan', {
    code: '000000',
  })).status, 400);
  const delivered = await call('POST', `/api/materials/orders/${order.id}/confirm-delivery`, 'tok-artisan', {
    code: paid.delivery_code,
  });
  assert.equal(delivered.json.data.order.status, 'delivered', JSON.stringify(delivered.json));
  assert.equal(delivered.json.data.order.delivery_confirmation_method, 'delivery_code');

  // Completion blocked until payouts recorded in full.
  const earlyComplete = await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'completed',
  });
  assert.equal(earlyComplete.status, 409);
  assert.equal(earlyComplete.json.code, 'SUPPLIER_PAYOUT_INCOMPLETE');

  // Payout records: exceeds payable, duplicate reference, idempotency key.
  assert.equal((await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'supplier', amount_kobo: SUPPLIER_PAYABLE + 1, reference: 'TRF-S0',
  })).status, 409);
  const payout = await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'supplier', amount_kobo: SUPPLIER_PAYABLE, reference: 'TRF-S1',
    paid_at: new Date().toISOString(), note: 'Manual bank transfer',
    idempotency_key: 'payout-1',
  });
  assert.equal(payout.status, 200, JSON.stringify(payout.json));
  assert.equal(payout.json.data.payout.method, 'manual_transfer_recorded_by_admin');
  const payoutReplay = await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'supplier', amount_kobo: SUPPLIER_PAYABLE, reference: 'TRF-S1',
    idempotency_key: 'payout-1',
  });
  assert.equal(payoutReplay.json.data.already_recorded, true);
  assert.equal(payoutReplay.json.data.payouts.length, 1);
  assert.equal((await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'supplier', amount_kobo: 1, reference: 'TRF-S1',
  })).status, 409);

  const markupPayout = await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'markup', amount_kobo: 100_000, reference: 'TRF-M1',
  });
  assert.equal(markupPayout.status, 200);
  const completed = await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'completed',
  });
  assert.equal(completed.json.data.order.status, 'completed');
  assert.equal(completed.json.data.order.supplier_paid_kobo, SUPPLIER_PAYABLE);
  assert.equal(completed.json.data.order.markup_paid_kobo, 100_000);
  assert.ok(completed.json.data.order.timeline.length >= 6);
  // Delivered/completed: no cancel-refund outside dispute.
  assert.equal((await call('POST', `/api/materials/orders/${order.id}/cancel`, 'tok-client', {})).status, 409);
});

test('photo proof delivery confirmation', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  const order = await createOrder(item.id);
  await payOrderCash(order.id);
  await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'preparing', supplier_contacted: true,
  });
  await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'out_for_delivery',
  });
  const form = new FormData();
  form.append('file', new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'proof.jpg');
  const uploadRes = await fetch(`${base}/api/materials/orders/${order.id}/delivery-proof`, {
    method: 'POST',
    headers: { Authorization: 'Bearer tok-artisan' },
    body: form,
  });
  const uploadJson = await uploadRes.json();
  assert.equal(uploadRes.status, 201, JSON.stringify(uploadJson));
  const proofPath = uploadJson.data.path;
  try {
    const delivered = await call('POST', `/api/materials/orders/${order.id}/confirm-delivery`, 'tok-artisan', {
      proof_path: proofPath,
    });
    assert.equal(delivered.json.data.order.status, 'delivered', JSON.stringify(delivered.json));
    assert.equal(delivered.json.data.order.delivery_confirmation_method, 'photo_proof');
  } finally {
    removeUpload(proofPath);
  }
});

test('cancel before preparing: full refund split wallet/cash', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  await WalletService.grantCredit({
    uid: 'client1', amountKobo: 700_000, reason: 'test credit', source: 'admin_grant',
  });
  const order = await createOrder(item.id);
  await payOrderCash(order.id, 700_000);
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 0);

  const cancelled = await call('POST', `/api/materials/orders/${order.id}/cancel`, 'tok-client', {
    reason: 'No longer needed',
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  const view = cancelled.json.data.order;
  assert.equal(view.status, 'refunded');
  assert.equal(view.refund_kobo, ORDER_TOTAL);
  assert.equal(view.refund_wallet_kobo, 700_000);
  assert.equal(view.refund_cash_kobo, ORDER_TOTAL - 700_000);
  assert.equal(paystackCalls.refund.length, 1);
  assert.equal(paystackCalls.refund[0].amountInKobo, ORDER_TOTAL - 700_000);
  assert.equal((await WalletService.getWallet('client1')).available_kobo, 700_000);
  // Second cancel refused, no double refund.
  assert.equal((await call('POST', `/api/materials/orders/${order.id}/cancel`, 'tok-client', {})).status, 409);
  assert.equal(paystackCalls.refund.length, 1);
});

test('admin partial refund after preparing; retained supplier payout capped', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  const order = await createOrder(item.id);
  await payOrderCash(order.id);
  await call('POST', `/api/admin/materials/orders/${order.id}/advance`, 'tok-admin', {
    to: 'preparing', supplier_contacted: true,
  });
  // Participant cannot cancel once preparing; admin needs amount + reason.
  assert.equal((await call('POST', `/api/materials/orders/${order.id}/cancel`, 'tok-client', {})).status, 403);
  assert.equal((await call('POST', `/api/admin/materials/orders/${order.id}/cancel`, 'tok-admin', {
    reason: 'Supplier short on stock',
  })).status, 400);
  const cancelled = await call('POST', `/api/admin/materials/orders/${order.id}/cancel`, 'tok-admin', {
    refund_amount_kobo: 1_200_000, reason: 'Supplier could only supply part of the order',
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
  assert.equal(cancelled.json.data.order.status, 'partially_refunded');
  assert.equal(cancelled.json.data.order.refund_kobo, 1_200_000);
  assert.equal(cancelled.json.data.order.retained_kobo, ORDER_TOTAL - 1_200_000);
  assert.equal(paystackCalls.refund[0].amountInKobo, 1_200_000);
  // Retained amount can be paid to supplier, no more.
  assert.equal((await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'supplier', amount_kobo: ORDER_TOTAL - 1_200_000 + 1, reference: 'TRF-P0',
  })).status, 409);
  const payout = await call('POST', `/api/admin/materials/orders/${order.id}/payouts`, 'tok-admin', {
    kind: 'supplier', amount_kobo: ORDER_TOTAL - 1_200_000, reference: 'TRF-P1',
  });
  assert.equal(payout.status, 200, JSON.stringify(payout.json));
});

test('dispute freeze blocks materials money movement', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  const order = await createOrder(item.id);
  db.seed('jobs/job1', { ...db.get('jobs/job1'), openDisputeId: 'dispute1' });
  const pay = await call('POST', `/api/materials/orders/${order.id}/approve-pay`, 'tok-client', {});
  assert.equal(pay.status, 409);
  assert.equal(pay.json.code, 'DISPUTE_FROZEN');
  // Unpaid cancel still allowed (no money moves).
  const cancelled = await call('POST', `/api/materials/orders/${order.id}/cancel`, 'tok-client', {});
  assert.equal(cancelled.json.data.order.status, 'cancelled');
  // Creating a new order while frozen is blocked.
  const create = await call('POST', '/api/materials/orders', 'tok-artisan', ORDER_BODY(item.id));
  assert.equal(create.status, 409);
  assert.equal(create.json.code, 'DISPUTE_FROZEN');

  seed();
  const { item: item2 } = await makeSupplierAndItem();
  const order2 = await createOrder(item2.id);
  await payOrderCash(order2.id);
  db.seed('jobs/job1', { ...db.get('jobs/job1'), openDisputeId: 'dispute1' });
  assert.equal((await call('POST', `/api/admin/materials/orders/${order2.id}/advance`, 'tok-admin', {
    to: 'preparing', supplier_contacted: true,
  })).status, 409);
  assert.equal((await call('POST', `/api/admin/materials/orders/${order2.id}/payouts`, 'tok-admin', {
    kind: 'supplier', amount_kobo: 1000, reference: 'TRF-D1',
  })).status, 409);
  assert.equal((await call('POST', `/api/materials/orders/${order2.id}/cancel`, 'tok-client', {})).status, 409);
});

test('analytics, ops queue and isolation', async () => {
  seed();
  const { item } = await makeSupplierAndItem();
  const order = await createOrder(item.id);
  await payOrderCash(order.id);

  // Isolation: strangers cannot read; lists are own-only.
  assert.equal((await call('GET', `/api/materials/orders/${order.id}`, 'tok-client2')).status, 403);
  assert.equal((await call('GET', `/api/materials/orders/${order.id}`, 'tok-artisan2')).status, 403);
  assert.equal((await call('GET', '/api/materials/orders', 'tok-client2')).json.total, 0);
  assert.equal((await call('GET', '/api/materials/orders', 'tok-client')).json.total, 1);
  assert.equal((await call('GET', '/api/materials/orders/job/job1', 'tok-client2')).status, 403);

  const summary = Materials.summarizeMaterials(
    [{ id: order.id, data: db.get(`materialsOrders/${order.id}`) }],
    {},
  );
  assert.equal(summary.gmv_kobo, ORDER_TOTAL);
  assert.equal(summary.orders_paid, 1);
  assert.equal(summary.refund_rate, 0);
  assert.equal(summary.top_items[0].name, 'Cement (50kg bag)');
  assert.equal(summary.top_suppliers[0].supplier_name, 'Abuja Building Supplies');
  assert.equal(summary.current.escrow_held_kobo, ORDER_TOTAL);
  assert.equal(summary.current.in_fulfilment, 1);

  const adminAnalytics = await call('GET', '/api/admin/materials/analytics', 'tok-admin');
  assert.equal(adminAnalytics.status, 200, JSON.stringify(adminAnalytics.json));
  assert.equal(adminAnalytics.json.data.gmv_kobo, ORDER_TOTAL);
  assert.equal(adminAnalytics.json.data.orders_paid, 1);

  const analytics = await call('GET', '/api/admin/analytics', 'tok-admin');
  assert.equal(analytics.status, 200, JSON.stringify(analytics.json).slice(0, 400));
  assert.equal(analytics.json.data.kpis.materials.gmv.kobo, ORDER_TOTAL);
  assert.equal(analytics.json.data.kpis.materials.current.escrow_held_kobo, ORDER_TOTAL);

  const ops = await call('GET', '/api/admin/ops', 'tok-admin');
  assert.equal(ops.status, 200, JSON.stringify(ops.json).slice(0, 400));
  assert.equal(ops.json.data.queues.materials_orders.count, 1);
  assert.equal(ops.json.data.queues.materials_orders.items[0].order_id, order.id);
});
