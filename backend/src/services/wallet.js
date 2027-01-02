const crypto = require('crypto');
const fb = require('../config/firebase');
const { ApiError } = require('../utils/errors');
const { Logger } = require('../utils/logger');
const { toIso } = require('../utils/helpers');

/**
 * Wallet credits, ledger-first, integer kobo, never a naked balance.
 *
 * Model:
 * - Every credit is a "lot" (walletLots) with its own expiry (default
 *   WALLET_CREDIT_EXPIRY_DAYS, 90) and remaining/reserved amounts, plus an
 *   append-only walletLedger entry. The wallets/{uid} account doc is only a
 *   transactional lock + cache; it is updated in the same transaction as the
 *   lot and ledger writes, never on its own. Displayed balances are derived
 *   from lots.
 * - Spending is oldest-expiring-first (FIFO by expiry, then creation).
 * - Checkout reserves specific lots (walletReservations/{paymentReference})
 *   so concurrent checkouts cannot double-spend; the reservation converts to
 *   a debit only when payment confirms, and is released on abandonment,
 *   supersession or expiry (cron). A lot that expires while reserved is
 *   still honoured for that reservation (it was locked before expiry); the
 *   unreserved remainder expires.
 * - Refund re-credits are new lots with a fresh expiry, idempotent by key,
 *   so a retried refund never credits twice.
 *
 * A per-user in-process mutex serializes mutations in this process; the
 * Firestore transaction on the account/lot docs is the cross-process guard.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const QUERY_LIMIT = 1000;
const MAX_GRANT_KOBO = 100 * 1000 * 1000; // ₦1,000,000 sanity cap per grant
// Withdrawable credit: money that was the user's (refund of a paid job,
// guarantee claim payout) or earned (referral reward). Promo/admin grant
// credit is spend-only and can never be withdrawn.
const WITHDRAWABLE_SOURCES = new Set(['refund', 'referral_reward', 'guarantee_claim', 'deposit']);
// Wallet deposit (fund) bounds: minimum NGN 100, maximum NGN 1,000,000
// per deposit. No Artiva fee is added; the user pays exactly the amount
// credited. Paystack charges are borne by Artiva, never silently added.
const MIN_DEPOSIT_KOBO = 100 * 100;
const MAX_DEPOSIT_KOBO = MAX_GRANT_KOBO;
const isWithdrawableSource = (source) => WITHDRAWABLE_SOURCES.has(source);
const now = () => fb.FieldValue.serverTimestamp();
const nairaOf = (kobo) => Math.round(kobo) / 100;

function defaultExpiryDays() {
  const n = Number(process.env.WALLET_CREDIT_EXPIRY_DAYS || 90);
  return Number.isFinite(n) && n >= 1 && n <= 365 ? Math.floor(n) : 90;
}

function checkoutHoldMinutes() {
  const n = Number(process.env.CHECKOUT_HOLD_MINUTES || 24 * 60);
  return Number.isFinite(n) && n >= 5 && n <= 7 * 24 * 60 ? Math.floor(n) : 24 * 60;
}

/* ---------------- keyed mutex (shared with promos/escrow) ---------------- */

const { AsyncLocalStorage } = require('async_hooks');
const lockChains = new Map();
const heldLocks = new AsyncLocalStorage();
function withLock(key, fn) {
  // Re-entrant: escrow holds wallet+promo locks while calling into the
  // wallet/promo services, which lock the same keys again.
  const held = heldLocks.getStore();
  if (held && held.has(key)) return fn();
  const prior = lockChains.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  const chain = prior.then(() => current);
  lockChains.set(key, chain);
  return prior.then(async () => {
    try {
      return await heldLocks.run(new Set([...(held || []), key]), fn);
    } finally {
      release();
      if (lockChains.get(key) === chain) lockChains.delete(key);
    }
  });
}

/** Acquire several locks in sorted order (deadlock-free nesting). */
function withLocks(keys, fn) {
  const sorted = [...new Set(keys.filter(Boolean))].sort();
  const run = (i) => (i >= sorted.length ? fn() : withLock(sorted[i], () => run(i + 1)));
  return run(0);
}

const walletLockKey = (uid) => `wallet:${uid}`;

/* ---------------- validation helpers ---------------- */

function assertKobo(value, field, { min = 0 } = {}) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) {
    throw new ApiError(400, `${field} must be an integer number of kobo (>= ${min}).`, 'INVALID_AMOUNT');
  }
  return n;
}

function dateOf(value) {
  const iso = toIso(value);
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const safeId = (raw) => String(raw).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 180);

/* ---------------- lots / balance derivation ---------------- */

async function loadLots(uid) {
  const snap = await fb.db.collection('walletLots').where('uid', '==', uid).limit(QUERY_LIMIT).get();
  return snap.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
}

function summarizeLots(lots, at = new Date()) {
  let availableKobo = 0;
  let reservedKobo = 0;
  let expiringSoonKobo = 0;
  let withdrawableKobo = 0;
  let spendOnlyKobo = 0;
  let nextExpiry = null;
  for (const lot of lots) {
    const remaining = Math.max(Number(lot.remainingKobo || 0), 0);
    const reserved = Math.min(Math.max(Number(lot.reservedKobo || 0), 0), remaining);
    reservedKobo += reserved;
    const expiresAt = dateOf(lot.expiresAt);
    const expired = expiresAt && expiresAt <= at;
    if (!expired) {
      availableKobo += remaining - reserved;
      if (isWithdrawableSource(lot.source)) withdrawableKobo += remaining - reserved;
      else spendOnlyKobo += remaining - reserved;
      if (remaining - reserved > 0 && expiresAt) {
        if (expiresAt.getTime() - at.getTime() <= 14 * DAY_MS) expiringSoonKobo += remaining - reserved;
        if (!nextExpiry || expiresAt < nextExpiry) nextExpiry = expiresAt;
      }
    }
  }
  return {
    availableKobo,
    withdrawableKobo,
    spendOnlyKobo,
    reservedKobo,
    liabilityKobo: availableKobo + reservedKobo,
    expiringSoonKobo,
    nextExpiryAt: nextExpiry ? nextExpiry.toISOString() : null,
  };
}

function lotView(lot, at = new Date()) {
  const remaining = Math.max(Number(lot.remainingKobo || 0), 0);
  const reserved = Math.min(Math.max(Number(lot.reservedKobo || 0), 0), remaining);
  const expiresAt = dateOf(lot.expiresAt);
  const expired = Boolean(expiresAt && expiresAt <= at);
  return {
    id: lot.id,
    source: lot.source || null,
    reason: lot.reason || null,
    original_kobo: Number(lot.originalKobo || 0),
    remaining_kobo: remaining,
    reserved_kobo: reserved,
    available_kobo: expired ? 0 : remaining - reserved,
    withdrawable: isWithdrawableSource(lot.source),
    expires_at: toIso(lot.expiresAt),
    expired,
    status: lot.status || 'active',
    created_at: toIso(lot.createdAt),
  };
}

/**
 * Expire unreserved remainders of due lots. Assumes the wallet lock is held.
 * Reserved portions stay honoured for their reservation.
 */
async function expireDueLotsLocked(uid, at = new Date()) {
  const lots = await loadLots(uid);
  const due = lots.filter((lot) => {
    const expiresAt = dateOf(lot.expiresAt);
    return expiresAt && expiresAt <= at
      && Number(lot.remainingKobo || 0) > Number(lot.reservedKobo || 0);
  });
  if (!due.length) return { expiredKobo: 0, lots: 0 };
  let expiredKobo = 0;
  const accountRef = fb.db.collection('wallets').doc(uid);
  await fb.db.runTransaction(async (tx) => {
    const accountSnap = await tx.get(accountRef);
    const account = accountSnap.exists ? accountSnap.data() : {};
    let accountExpired = 0;
    for (const lot of due) {
      const snap = await tx.get(lot.ref);
      if (!snap.exists) continue;
      const current = snap.data();
      const remaining = Number(current.remainingKobo || 0);
      const reserved = Number(current.reservedKobo || 0);
      const amount = remaining - reserved;
      if (amount <= 0) continue;
      const entryId = safeId(`expire_${lot.id}_${remaining}`);
      const entryRef = fb.db.collection('walletLedger').doc(entryId);
      const entrySnap = await tx.get(entryRef);
      if (!entrySnap.exists) {
        tx.set(entryRef, {
          uid, type: 'expire', amountKobo: amount, signedKobo: -amount,
          source: current.source || null, reason: 'Credit expired',
          refType: 'wallet_lot', refId: lot.id, lotId: lot.id,
          expiresAt: current.expiresAt || null, createdAt: now(),
        });
      }
      tx.update(lot.ref, {
        remainingKobo: reserved,
        status: reserved > 0 ? 'expiring_reserved' : 'expired',
        expiredKobo: Number(current.expiredKobo || 0) + amount,
        updatedAt: now(),
      });
      expiredKobo += amount;
      accountExpired += amount;
    }
    if (accountExpired > 0) {
      tx.set(accountRef, {
        uid,
        availableKobo: Math.max(Number(account.availableKobo || 0) - accountExpired, 0),
        totalExpiredKobo: Number(account.totalExpiredKobo || 0) + accountExpired,
        version: Number(account.version || 0) + 1,
        updatedAt: now(),
      }, { merge: true });
    }
  });
  if (expiredKobo > 0) Logger.info(`Wallet credits expired for ${uid}: ${expiredKobo} kobo`);
  return { expiredKobo, lots: due.length };
}

/* ---------------- grants / re-credits ---------------- */

/**
 * Grant credit as a new lot + ledger entry, transactionally with the
 * account cache. `idempotencyKey` makes retries safe (referral rewards,
 * refund re-credits): the same key returns the original lot, never a second.
 */
async function grantCredit({
  uid, amountKobo, reason, source = 'admin_grant', refType = null, refId = null,
  actorUid = null, expiryDays = null, idempotencyKey = null,
}) {
  if (!uid) throw new ApiError(400, 'uid is required.', 'UID_REQUIRED');
  const amount = assertKobo(amountKobo, 'amount_kobo', { min: 1 });
  if (amount > MAX_GRANT_KOBO) throw new ApiError(400, 'Grant exceeds the per-grant cap.', 'INVALID_AMOUNT');
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new ApiError(400, 'A reason is required for wallet credit.', 'REASON_REQUIRED');
  // expiryDays 0 = never expires (funded deposit money is the user's own).
  const days = expiryDays === null || expiryDays === undefined
    ? defaultExpiryDays()
    : assertKobo(expiryDays, 'expiry_days', { min: 0 });
  if (days > 365) throw new ApiError(400, 'expiry_days cannot exceed 365.', 'INVALID_EXPIRY');
  const lotId = idempotencyKey
    ? safeId(`lot_${idempotencyKey}`)
    : `lot_${crypto.randomBytes(12).toString('hex')}`;
  const entryId = idempotencyKey
    ? safeId(`credit_${idempotencyKey}`)
    : `credit_${crypto.randomBytes(12).toString('hex')}`;
  const expiresAt = days === 0 ? null : new Date(Date.now() + days * DAY_MS).toISOString();

  return withLock(walletLockKey(uid), async () => {
    await expireDueLotsLocked(uid);
    const lotRef = fb.db.collection('walletLots').doc(lotId);
    const entryRef = fb.db.collection('walletLedger').doc(entryId);
    const accountRef = fb.db.collection('wallets').doc(uid);
    let result = null;
    await fb.db.runTransaction(async (tx) => {
      const [lotSnap, accountSnap] = await Promise.all([tx.get(lotRef), tx.get(accountRef)]);
      if (lotSnap.exists) {
        const existingLot = lotSnap.data();
        if (existingLot.uid !== uid || Number(existingLot.originalKobo) !== amount
          || existingLot.source !== source) {
          throw new ApiError(409, 'This idempotency key was used for a different credit.', 'CREDIT_CONFLICT');
        }
        result = { lot: { id: lotId, ...existingLot }, alreadyCredited: true };
        return;
      }
      const account = accountSnap.exists ? accountSnap.data() : {};
      const lot = {
        uid, source, reason: cleanReason, refType, refId,
        originalKobo: amount, remainingKobo: amount, reservedKobo: 0, expiredKobo: 0,
        expiresAt, status: 'active', actorUid,
        createdAt: now(), updatedAt: now(),
      };
      tx.set(lotRef, lot);
      tx.set(entryRef, {
        uid, type: source === 'refund' ? 'refund_credit' : source === 'deposit' ? 'deposit' : 'credit',
        amountKobo: amount, signedKobo: amount,
        source, reason: cleanReason, refType, refId, lotId,
        expiresAt, actorUid, createdAt: now(),
      });
      tx.set(accountRef, {
        uid,
        availableKobo: Number(account.availableKobo || 0) + amount,
        reservedKobo: Number(account.reservedKobo || 0),
        totalCreditedKobo: Number(account.totalCreditedKobo || 0) + amount,
        totalDebitedKobo: Number(account.totalDebitedKobo || 0),
        totalExpiredKobo: Number(account.totalExpiredKobo || 0),
        version: Number(account.version || 0) + 1,
        updatedAt: now(),
      }, { merge: true });
      result = { lot: { id: lotId, ...lot }, alreadyCredited: false };
    });
    Logger.info(`Wallet credit ${result.alreadyCredited ? '(idempotent replay) ' : ''}${amount} kobo to ${uid} (${source})`);
    return {
      ...result,
      amount_kobo: amount,
      amount_naira: nairaOf(amount),
      expires_at: result.lot.expiresAt || expiresAt,
    };
  });
}

/* ---------------- reservations ---------------- */

/**
 * Reserve wallet funds for a checkout. Oldest-expiring lots first.
 * Idempotent per payment reference.
 */
async function reserveForCheckout({ uid, amountKobo, paymentReference, jobId }) {
  const amount = assertKobo(amountKobo, 'wallet_amount_kobo', { min: 0 });
  if (amount === 0) return null;
  if (!paymentReference) throw new ApiError(400, 'payment reference is required.', 'REFERENCE_REQUIRED');
  return withLock(walletLockKey(uid), async () => {
    await expireDueLotsLocked(uid);
    const reservationRef = fb.db.collection('walletReservations').doc(paymentReference);
    const accountRef = fb.db.collection('wallets').doc(uid);
    const lots = await loadLots(uid);
    const at = new Date();
    const spendable = lots
      .map((lot) => ({
        ...lot,
        available: Math.max(Number(lot.remainingKobo || 0) - Number(lot.reservedKobo || 0), 0),
        expiresAtDate: dateOf(lot.expiresAt),
      }))
      .filter((lot) => lot.available > 0 && !(lot.expiresAtDate && lot.expiresAtDate <= at))
      .sort((a, b) => {
        const ea = a.expiresAtDate ? a.expiresAtDate.getTime() : Number.MAX_SAFE_INTEGER;
        const eb = b.expiresAtDate ? b.expiresAtDate.getTime() : Number.MAX_SAFE_INTEGER;
        if (ea !== eb) return ea - eb;
        return String(toIso(a.createdAt) || '').localeCompare(String(toIso(b.createdAt) || ''));
      });
    const totalAvailable = spendable.reduce((s, l) => s + l.available, 0);

    let reservation = null;
    await fb.db.runTransaction(async (tx) => {
      const [existingSnap, accountSnap] = await Promise.all([tx.get(reservationRef), tx.get(accountRef)]);
      if (existingSnap.exists) {
        const existing = existingSnap.data();
        if (existing.uid !== uid || Number(existing.amountKobo) !== amount) {
          throw new ApiError(409, 'This payment reference already has a different wallet reservation.', 'WALLET_RESERVATION_CONFLICT');
        }
        if (['reserved', 'confirmed'].includes(existing.status)) {
          reservation = { id: paymentReference, ...existing, alreadyReserved: true };
          return;
        }
        throw new ApiError(409, `Wallet reservation is ${existing.status}; start a new checkout.`, 'WALLET_RESERVATION_CLOSED');
      }
      if (totalAvailable < amount) {
        throw new ApiError(409, 'Insufficient wallet balance for the requested amount.', 'WALLET_INSUFFICIENT', {
          available_kobo: totalAvailable, requested_kobo: amount,
        });
      }
      // Re-read lots inside the transaction and allocate FIFO by expiry.
      const allocations = [];
      let remainingToAllocate = amount;
      for (const candidate of spendable) {
        if (remainingToAllocate <= 0) break;
        const snap = await tx.get(candidate.ref);
        if (!snap.exists) continue;
        const current = snap.data();
        const available = Math.max(Number(current.remainingKobo || 0) - Number(current.reservedKobo || 0), 0);
        const expiresAt = dateOf(current.expiresAt);
        if (available <= 0 || (expiresAt && expiresAt <= at)) continue;
        const take = Math.min(available, remainingToAllocate);
        allocations.push({ lotId: candidate.id, amountKobo: take });
        remainingToAllocate -= take;
        tx.update(candidate.ref, {
          reservedKobo: Number(current.reservedKobo || 0) + take,
          updatedAt: now(),
        });
      }
      if (remainingToAllocate > 0) {
        throw new ApiError(409, 'Insufficient wallet balance for the requested amount.', 'WALLET_INSUFFICIENT', {
          available_kobo: totalAvailable, requested_kobo: amount,
        });
      }
      const account = accountSnap.exists ? accountSnap.data() : {};
      const expiresAt = new Date(Date.now() + checkoutHoldMinutes() * 60 * 1000).toISOString();
      reservation = {
        uid, jobId: jobId || null, paymentReference, amountKobo: amount,
        allocations, status: 'reserved', expiresAt,
        createdAt: now(), updatedAt: now(),
      };
      tx.set(reservationRef, reservation);
      tx.set(fb.db.collection('walletLedger').doc(safeId(`reserve_${paymentReference}`)), {
        uid, type: 'reservation', amountKobo: amount, signedKobo: 0,
        source: 'checkout', reason: 'Reserved for checkout',
        refType: 'payment', refId: paymentReference, allocations,
        expiresAt, createdAt: now(),
      });
      tx.set(accountRef, {
        uid,
        availableKobo: Math.max(Number(account.availableKobo || 0) - amount, 0),
        reservedKobo: Number(account.reservedKobo || 0) + amount,
        version: Number(account.version || 0) + 1,
        updatedAt: now(),
      }, { merge: true });
      reservation = { id: paymentReference, ...reservation };
    });
    return reservation;
  });
}

/**
 * Load reservation + lots + account inside a caller's transaction so escrow
 * confirmation (payment paid + promo claim + wallet debit) is one atomic tx.
 */
async function loadReservationForTx(tx, paymentReference) {
  const reservationRef = fb.db.collection('walletReservations').doc(paymentReference);
  const reservationSnap = await tx.get(reservationRef);
  if (!reservationSnap.exists) return null;
  const reservation = reservationSnap.data();
  const accountRef = fb.db.collection('wallets').doc(reservation.uid);
  const accountSnap = await tx.get(accountRef);
  const lots = [];
  for (const allocation of reservation.allocations || []) {
    const lotRef = fb.db.collection('walletLots').doc(allocation.lotId);
    const lotSnap = await tx.get(lotRef);
    lots.push({ ref: lotRef, id: allocation.lotId, allocation, data: lotSnap.exists ? lotSnap.data() : null });
  }
  return { reservationRef, reservation, accountRef, account: accountSnap.exists ? accountSnap.data() : {}, lots };
}

/** Convert a reservation to a debit inside the caller's transaction. */
function applyConfirmInTx(tx, loaded, paymentReference) {
  if (!loaded) return { confirmedKobo: 0 };
  const { reservationRef, reservation, accountRef, account, lots } = loaded;
  if (reservation.status === 'confirmed') return { confirmedKobo: Number(reservation.amountKobo || 0), alreadyConfirmed: true };
  if (reservation.status !== 'reserved') {
    throw new ApiError(409, `Wallet reservation is ${reservation.status}; this checkout can no longer be funded from wallet.`, 'WALLET_RESERVATION_CLOSED');
  }
  for (const { ref, allocation, data } of lots) {
    if (!data) throw new ApiError(409, 'A reserved wallet credit lot is missing.', 'WALLET_LOT_MISSING');
    const remaining = Number(data.remainingKobo || 0);
    const reserved = Number(data.reservedKobo || 0);
    if (remaining < allocation.amountKobo || reserved < allocation.amountKobo) {
      throw new ApiError(409, 'Reserved wallet funds are no longer available.', 'WALLET_RESERVATION_INVALID');
    }
    const newRemaining = remaining - allocation.amountKobo;
    tx.update(ref, {
      remainingKobo: newRemaining,
      reservedKobo: reserved - allocation.amountKobo,
      status: newRemaining === 0 ? 'spent' : (data.status === 'expiring_reserved' ? 'expired' : 'active'),
      updatedAt: now(),
    });
  }
  const amount = Number(reservation.amountKobo || 0);
  tx.update(reservationRef, { status: 'confirmed', confirmedAt: now(), updatedAt: now() });
  tx.set(fb.db.collection('walletLedger').doc(safeId(`debit_${paymentReference}`)), {
    uid: reservation.uid, type: 'debit', amountKobo: amount, signedKobo: -amount,
    source: 'checkout', reason: 'Wallet applied to job checkout',
    refType: 'payment', refId: paymentReference,
    allocations: reservation.allocations || [], createdAt: now(),
  });
  tx.set(accountRef, {
    uid: reservation.uid,
    reservedKobo: Math.max(Number(account.reservedKobo || 0) - amount, 0),
    totalDebitedKobo: Number(account.totalDebitedKobo || 0) + amount,
    version: Number(account.version || 0) + 1,
    updatedAt: now(),
  }, { merge: true });
  return { confirmedKobo: amount };
}

/** Release a reservation (abandoned / superseded / expired checkout). */
async function releaseReservation(paymentReference, reason = 'released') {
  const reservationRef = fb.db.collection('walletReservations').doc(paymentReference);
  const snap = await reservationRef.get();
  if (!snap.exists) return { released: false, reason: 'not_found' };
  const uid = snap.data().uid;
  return withLock(walletLockKey(uid), async () => {
    let result = { released: false };
    await fb.db.runTransaction(async (tx) => {
      const loaded = await loadReservationForTx(tx, paymentReference);
      if (!loaded) { result = { released: false, reason: 'not_found' }; return; }
      const { reservation, accountRef, account, lots } = loaded;
      if (reservation.status === 'confirmed') { result = { released: false, reason: 'confirmed' }; return; }
      if (reservation.status !== 'reserved') { result = { released: false, reason: reservation.status }; return; }
      for (const { ref, allocation, data } of lots) {
        if (!data) continue;
        tx.update(ref, {
          reservedKobo: Math.max(Number(data.reservedKobo || 0) - allocation.amountKobo, 0),
          updatedAt: now(),
        });
      }
      const amount = Number(reservation.amountKobo || 0);
      const status = reason === 'expired' ? 'expired' : 'released';
      tx.update(reservationRef, { status, releasedAt: now(), releaseReason: reason, updatedAt: now() });
      tx.set(fb.db.collection('walletLedger').doc(safeId(`release_${paymentReference}`)), {
        uid, type: 'reservation_release', amountKobo: amount, signedKobo: 0,
        source: 'checkout', reason: `Reservation ${status}: ${reason}`,
        refType: 'payment', refId: paymentReference,
        allocations: reservation.allocations || [], createdAt: now(),
      });
      tx.set(accountRef, {
        uid,
        availableKobo: Number(account.availableKobo || 0) + amount,
        reservedKobo: Math.max(Number(account.reservedKobo || 0) - amount, 0),
        version: Number(account.version || 0) + 1,
        updatedAt: now(),
      }, { merge: true });
      result = { released: true, amountKobo: amount, status };
    });
    // Freed lots may already be past expiry; expire them now.
    if (result.released) await expireDueLotsLocked(uid).catch(() => {});
    return result;
  });
}

/* ---------------- withdrawals ----------------
 * Withdrawable credit (refund / referral_reward / guarantee_claim lots)
 * can be requested out to a verified bank account. Promo and admin grant
 * credit is spend-only. A request reserves specific lots so the same
 * credit cannot be spent or withdrawn twice; an admin (finance) approves
 * or rejects. Approval in Paystack TEST mode debits the lots and records
 * approved_test_no_transfer: no real transfer is sent. In live mode a
 * Paystack transfer is initiated and lots debit only on transfer.success;
 * failure or rejection releases the reservation. No minimum or fee is
 * charged beyond what already exists in code (none).
 */

function bankView(bank) {
  if (!bank || !bank.accountNumber) return null;
  return {
    account_name: bank.accountName || null,
    account_number_last4: String(bank.accountNumber).slice(-4),
    bank_name: bank.bankName || null,
    bank_verified: bank.bankVerified === true,
    has_recipient: Boolean(bank.recipientCode),
  };
}

async function loadBank(uid) {
  const own = await fb.db.collection('privateWalletBank').doc(uid).get();
  if (own.exists && own.data().bankDetails) return own.data().bankDetails;
  const artisan = await fb.db.collection('privateArtisans').doc(uid).get();
  if (artisan.exists && artisan.data().bankDetails) return artisan.data().bankDetails;
  return null;
}

/** Register withdrawal bank: name resolved via Paystack, never faked. */
async function registerBank(uid, raw, user = null) {
  const accountNumber = String(raw?.account_number || raw?.accountNumber || '').trim();
  const bankCode = String(raw?.bank_code || raw?.bankCode || '').trim();
  if (!/^\d{10}$/.test(accountNumber)) throw new ApiError(400, 'account_number must be 10 digits', 'INVALID_BANK');
  if (!bankCode) throw new ApiError(400, 'Select your bank', 'INVALID_BANK');
  // Step-up before any Paystack call or write (P2 audit).
  const existingBank = await loadBank(uid);
  const { assertBankStepUp } = require('./bankStepUp');
  await assertBankStepUp({
    user, existing: existingBank, accountNumber, bankCode,
    otpCode: raw?.otp_code || raw?.otpCode,
  });
  const { PaystackService } = require('./paystack');
  if (!PaystackService.hasKey()) {
    throw new ApiError(503, 'Bank verification is not configured on this server.', 'PAYSTACK_NOT_CONFIGURED');
  }
  const resolved = await PaystackService.resolveAccount({ accountNumber, bankCode });
  const recipient = await PaystackService.createTransferRecipient({
    name: resolved.account_name, accountNumber, bankCode,
  });
  let bankName = null;
  try {
    const banks = await PaystackService.listBanks();
    bankName = banks.find((b) => String(b.code) === String(bankCode))?.name || null;
  } catch { bankName = null; }
  const bank = {
    accountNumber, bankCode, bankName, accountName: resolved.account_name,
    bankVerified: true, recipientCode: recipient.recipient_code,
  };
  await fb.db.collection('privateWalletBank').doc(uid).set(
    {
      uid, bankDetails: bank, updatedAt: now(),
      bankChangedAt: now(),
      previousBankLast4: existingBank?.accountNumber
        ? String(existingBank.accountNumber).slice(-4) : null,
    },
    { merge: true },
  );
  // Masked before/after audit + detection event (never the plain
  // account number). Same-bank re-save records nothing.
  await require('./adminAudit').auditBankChange({
    uid, before: existingBank, after: bank, source: 'wallet_bank_account',
  });
  return bankView(bank);
}

function withdrawalView(id, w) {
  return {
    id,
    uid: w.uid,
    amount_kobo: Number(w.amountKobo || 0),
    amount_naira: nairaOf(Number(w.amountKobo || 0)),
    status: w.status,
    test_mode: w.testMode === true,
    bank: bankView(w.bank),
    transfer_reference: w.transferReference || null,
    decision_reason: w.decisionReason || null,
    created_at: toIso(w.createdAt),
    decided_at: toIso(w.decidedAt),
  };
}

async function requestWithdrawal(uid, { amountKobo, idempotencyKey = null } = {}) {
  const amount = assertKobo(amountKobo, 'amount_kobo', { min: 1 });
  const bank = await loadBank(uid);
  if (!bank || bank.bankVerified !== true || !bank.recipientCode) {
    throw new ApiError(409, 'Add a verified bank account before requesting a withdrawal.', 'BANK_REQUIRED');
  }
  const withdrawalId = idempotencyKey
    ? safeId(`wd_${uid}_${idempotencyKey}`)
    : `wd_${crypto.randomBytes(12).toString('hex')}`;
  return withLock(walletLockKey(uid), async () => {
    await expireDueLotsLocked(uid);
    const ref = fb.db.collection('walletWithdrawals').doc(withdrawalId);
    const existing = await ref.get();
    if (existing.exists) {
      const w = existing.data();
      if (w.uid !== uid || Number(w.amountKobo) !== amount) {
        throw new ApiError(409, 'This idempotency key was used for a different withdrawal.', 'WITHDRAWAL_CONFLICT');
      }
      return { ...withdrawalView(withdrawalId, w), already_requested: true };
    }
    // Incident payout pause: no reservation is taken while paused.
    require('./payoutPause').assertPayoutsNotPaused();
    const lots = await loadLots(uid);
    const at = new Date();
    const spendable = lots
      .filter((lot) => isWithdrawableSource(lot.source))
      .map((lot) => ({
        ...lot,
        available: Math.max(Number(lot.remainingKobo || 0) - Number(lot.reservedKobo || 0), 0),
        expiresAtDate: dateOf(lot.expiresAt),
      }))
      .filter((lot) => lot.available > 0 && !(lot.expiresAtDate && lot.expiresAtDate <= at))
      .sort((a, b) => {
        const ea = a.expiresAtDate ? a.expiresAtDate.getTime() : Number.MAX_SAFE_INTEGER;
        const eb = b.expiresAtDate ? b.expiresAtDate.getTime() : Number.MAX_SAFE_INTEGER;
        return ea - eb;
      });
    const total = spendable.reduce((sum, lot) => sum + lot.available, 0);
    if (total < amount) {
      throw new ApiError(409, 'Amount is more than your withdrawable credit. Promo credit cannot be withdrawn.', 'WITHDRAWAL_INSUFFICIENT', {
        withdrawable_kobo: total, requested_kobo: amount,
      });
    }
    const accountRef = fb.db.collection('wallets').doc(uid);
    let view = null;
    await fb.db.runTransaction(async (tx) => {
      const [existingSnap, accountSnap] = await Promise.all([tx.get(ref), tx.get(accountRef)]);
      if (existingSnap.exists) {
        const w = existingSnap.data();
        if (w.uid !== uid || Number(w.amountKobo) !== amount) {
          throw new ApiError(409, 'This idempotency key was used for a different withdrawal.', 'WITHDRAWAL_CONFLICT');
        }
        view = { ...withdrawalView(withdrawalId, w), already_requested: true };
        return;
      }
      const allocations = [];
      let left = amount;
      for (const candidate of spendable) {
        if (left <= 0) break;
        const snap = await tx.get(candidate.ref);
        if (!snap.exists) continue;
        const current = snap.data();
        if (!isWithdrawableSource(current.source)) continue;
        const available = Math.max(Number(current.remainingKobo || 0) - Number(current.reservedKobo || 0), 0);
        const expiresAt = dateOf(current.expiresAt);
        if (available <= 0 || (expiresAt && expiresAt <= at)) continue;
        const take = Math.min(available, left);
        allocations.push({ lotId: candidate.id, amountKobo: take, source: current.source });
        left -= take;
        tx.update(candidate.ref, { reservedKobo: Number(current.reservedKobo || 0) + take, updatedAt: now() });
      }
      if (left > 0) throw new ApiError(409, 'Withdrawable credit changed, please retry.', 'WITHDRAWAL_INSUFFICIENT');
      const account = accountSnap.exists ? accountSnap.data() : {};
      const record = {
        uid, amountKobo: amount, allocations, status: 'pending_approval',
        bank, testMode: null, transferReference: null,
        createdAt: now(), updatedAt: now(),
      };
      tx.set(ref, record);
      tx.set(fb.db.collection('walletLedger').doc(safeId(`withdrawal_reserve_${withdrawalId}`)), {
        uid, type: 'withdrawal_reservation', amountKobo: amount, signedKobo: 0,
        source: 'withdrawal', reason: 'Withdrawal requested, awaiting approval',
        refType: 'wallet_withdrawal', refId: withdrawalId, allocations, createdAt: now(),
      });
      tx.set(accountRef, {
        uid,
        availableKobo: Math.max(Number(account.availableKobo || 0) - amount, 0),
        reservedKobo: Number(account.reservedKobo || 0) + amount,
        version: Number(account.version || 0) + 1, updatedAt: now(),
      }, { merge: true });
      view = withdrawalView(withdrawalId, record);
    });
    return view;
  });
}

async function listWithdrawals(uid) {
  const snap = await fb.db.collection('walletWithdrawals').where('uid', '==', uid).limit(100).get();
  return snap.docs.map((d) => withdrawalView(d.id, d.data()))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

async function listAdminWithdrawals(status = null) {
  const snap = await fb.db.collection('walletWithdrawals').limit(QUERY_LIMIT).get();
  return snap.docs.map((d) => withdrawalView(d.id, d.data()))
    .filter((w) => !status || w.status === status)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

/** Debit or release a withdrawal reservation inside one transaction. */
async function settleWithdrawalLocked(withdrawalId, { debit, status, actorUid, reason, testMode, transferReference }) {
  const ref = fb.db.collection('walletWithdrawals').doc(withdrawalId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Withdrawal not found', 'WITHDRAWAL_NOT_FOUND');
  const w = snap.data();
  const accountRef = fb.db.collection('wallets').doc(w.uid);
  let view = null;
  await fb.db.runTransaction(async (tx) => {
    const [freshSnap, accountSnap] = await Promise.all([tx.get(ref), tx.get(accountRef)]);
    const fresh = freshSnap.data();
    if (!['pending_approval', 'transfer_pending'].includes(fresh.status)) {
      view = withdrawalView(withdrawalId, fresh);
      return;
    }
    for (const allocation of fresh.allocations || []) {
      const lotRef = fb.db.collection('walletLots').doc(allocation.lotId);
      const lotSnap = await tx.get(lotRef);
      if (!lotSnap.exists) continue;
      const lot = lotSnap.data();
      tx.update(lotRef, {
        remainingKobo: debit
          ? Math.max(Number(lot.remainingKobo || 0) - allocation.amountKobo, 0)
          : Number(lot.remainingKobo || 0),
        reservedKobo: Math.max(Number(lot.reservedKobo || 0) - allocation.amountKobo, 0),
        updatedAt: now(),
      });
    }
    const amount = Number(fresh.amountKobo || 0);
    const account = accountSnap.exists ? accountSnap.data() : {};
    tx.set(accountRef, {
      uid: w.uid,
      availableKobo: debit
        ? Number(account.availableKobo || 0)
        : Number(account.availableKobo || 0) + amount,
      reservedKobo: Math.max(Number(account.reservedKobo || 0) - amount, 0),
      totalDebitedKobo: Number(account.totalDebitedKobo || 0) + (debit ? amount : 0),
      version: Number(account.version || 0) + 1, updatedAt: now(),
    }, { merge: true });
    tx.set(fb.db.collection('walletLedger').doc(safeId(`withdrawal_settle_${withdrawalId}_${status}`)), {
      uid: w.uid, type: debit ? 'withdrawal' : 'withdrawal_release',
      amountKobo: amount, signedKobo: debit ? -amount : 0,
      source: 'withdrawal', reason: reason || status,
      refType: 'wallet_withdrawal', refId: withdrawalId,
      allocations: fresh.allocations || [], actorUid: actorUid || null, createdAt: now(),
    });
    const update = {
      status, decisionReason: reason || null, decidedBy: actorUid || null,
      decidedAt: now(), updatedAt: now(),
      ...(testMode !== undefined ? { testMode } : {}),
      ...(transferReference ? { transferReference } : {}),
    };
    tx.update(ref, update);
    view = withdrawalView(withdrawalId, { ...fresh, ...update, decidedAt: new Date().toISOString() });
  });
  return view;
}

async function decideWithdrawal(withdrawalId, { approve, actorUid, reason = null } = {}) {
  const ref = fb.db.collection('walletWithdrawals').doc(withdrawalId);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Withdrawal not found', 'WITHDRAWAL_NOT_FOUND');
  const w = snap.data();
  if (actorUid && actorUid === w.uid) {
    throw new ApiError(403, 'You cannot approve your own withdrawal.', 'SELF_APPROVAL_BLOCKED');
  }
  if (w.status !== 'pending_approval') return withdrawalView(withdrawalId, w);
  return withLock(walletLockKey(w.uid), async () => {
    // Re-read inside the lock: a concurrent approve/reject that settled
    // first must win; never initiate a transfer from a stale read.
    const freshSnap = await ref.get();
    const fresh = freshSnap.data();
    if (fresh.status !== 'pending_approval') return withdrawalView(withdrawalId, fresh);
    w.amountKobo = fresh.amountKobo;
    w.bank = fresh.bank;
    if (!approve) {
      return settleWithdrawalLocked(withdrawalId, {
        debit: false, status: 'rejected', actorUid,
        reason: reason || 'Withdrawal rejected, credit returned to wallet',
      });
    }
    // Incident payout pause: approval debits nothing while paused;
    // the withdrawal stays pending_approval for after the incident.
    require('./payoutPause').assertPayoutsNotPaused();
    const { PaystackService } = require('./paystack');
    if (!PaystackService.isLiveMode()) {
      // Test mode: debit and record, never send a real transfer.
      return settleWithdrawalLocked(withdrawalId, {
        debit: true, status: 'approved_test_no_transfer', actorUid, testMode: true,
        reason: reason || 'Approved in test mode, no real transfer sent',
      });
    }
    const reference = `wallet_wd_${withdrawalId}`;
    try {
      const transfer = await PaystackService.initiateTransfer({
        amountInKobo: Number(w.amountKobo),
        recipientCode: w.bank?.recipientCode,
        reason: 'Artiva wallet withdrawal',
        reference,
      });
      const status = String(transfer?.status || '').toLowerCase();
      if (status === 'success') {
        return settleWithdrawalLocked(withdrawalId, {
          debit: true, status: 'paid', actorUid, testMode: false,
          transferReference: reference, reason: reason || 'Withdrawal paid',
        });
      }
      await fb.db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (cur.exists && cur.data().status === 'pending_approval') {
          tx.update(ref, { status: 'transfer_pending', transferReference: reference, testMode: false, updatedAt: now() });
        }
      });
      const fresh = await ref.get();
      return withdrawalView(withdrawalId, fresh.data());
    } catch (err) {
      // Paused between approval check and transfer: nothing sent,
      // withdrawal stays pending_approval (not failed).
      if (err.code === 'PAYOUTS_PAUSED') throw err;
      if (err.paystackDefinitive) {
        return settleWithdrawalLocked(withdrawalId, {
          debit: false, status: 'failed', actorUid, testMode: false,
          transferReference: reference,
          reason: `Transfer failed: ${err.message}. Credit returned to wallet.`,
        });
      }
      await fb.db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (cur.exists && cur.data().status === 'pending_approval') {
          tx.update(ref, { status: 'transfer_pending', transferReference: reference, testMode: false, updatedAt: now() });
        }
      });
      const fresh = await ref.get();
      return withdrawalView(withdrawalId, fresh.data());
    }
  });
}

/** Settle a wallet withdrawal from a Paystack transfer webhook. Idempotent. */
async function handleWithdrawalTransferEvent(event) {
  const reference = event?.data?.reference || '';
  if (!String(reference).startsWith('wallet_wd_')) return { handled: false };
  const withdrawalId = String(reference).slice('wallet_wd_'.length);
  const snap = await fb.db.collection('walletWithdrawals').doc(withdrawalId).get();
  if (!snap.exists) return { handled: true, processed: false };
  const w = snap.data();
  if (event.event === 'transfer.reversed' && w.status === 'paid') {
    // Reversal after success: re-credit exactly once (idempotency key),
    // never silently keep the debit.
    await grantCredit({
      uid: w.uid, amountKobo: Number(w.amountKobo),
      reason: 'Withdrawal transfer reversed, credit returned',
      source: 'refund', refType: 'wallet_withdrawal', refId: withdrawalId,
      expiryDays: 0, idempotencyKey: `withdrawal_reversal_${withdrawalId}`,
    });
    await fb.db.collection('walletWithdrawals').doc(withdrawalId).update({ status: 'reversal_recredited', updatedAt: now() });
    return { handled: true, processed: true, status: 'reversal_recredited' };
  }
  if (!['transfer_pending', 'pending_approval'].includes(w.status)) {
    return { handled: true, processed: true, status: w.status };
  }
  return withLock(walletLockKey(w.uid), async () => {
    if (event.event === 'transfer.success') {
      const view = await settleWithdrawalLocked(withdrawalId, {
        debit: true, status: 'paid', testMode: false,
        transferReference: reference, reason: 'Withdrawal paid',
      });
      return { handled: true, processed: true, status: view.status };
    }
    const view = await settleWithdrawalLocked(withdrawalId, {
      debit: false, status: 'failed', testMode: false,
      transferReference: reference,
      reason: 'Transfer failed or reversed. Credit returned to wallet.',
    });
    return { handled: true, processed: true, status: view.status };
  });
}

/* ---------------- reads ---------------- */

async function getWallet(uid) {
  return withLock(walletLockKey(uid), async () => {
    await expireDueLotsLocked(uid);
    const lots = await loadLots(uid);
    const summary = summarizeLots(lots);
    const activeLots = lots
      .filter((lot) => Number(lot.remainingKobo || 0) > 0)
      .sort((a, b) => String(toIso(a.expiresAt) || '').localeCompare(String(toIso(b.expiresAt) || '')))
      .map((lot) => lotView(lot));
    return {
      currency: 'NGN',
      available_kobo: summary.availableKobo,
      available_naira: nairaOf(summary.availableKobo),
      withdrawable_kobo: summary.withdrawableKobo,
      withdrawable_naira: nairaOf(summary.withdrawableKobo),
      spend_only_kobo: summary.spendOnlyKobo,
      spend_only_naira: nairaOf(summary.spendOnlyKobo),
      reserved_kobo: summary.reservedKobo,
      reserved_naira: nairaOf(summary.reservedKobo),
      liability_kobo: summary.liabilityKobo,
      expiring_soon_kobo: summary.expiringSoonKobo,
      expiring_soon_naira: nairaOf(summary.expiringSoonKobo),
      next_expiry_at: summary.nextExpiryAt,
      lots: activeLots,
      bank: bankView(await loadBank(uid)),
      withdrawals: await listWithdrawals(uid),
      deposits: await listDeposits(uid),
      deposit: {
        min_kobo: MIN_DEPOSIT_KOBO,
        max_kobo: MAX_DEPOSIT_KOBO,
        fee_kobo: 0,
        test_mode: !require('./paystack').PaystackService.isLiveMode(),
      },
      truncated: lots.length >= QUERY_LIMIT,
    };
  });
}

async function getHistory(uid, query = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  const snap = await fb.db.collection('walletLedger').where('uid', '==', uid).limit(QUERY_LIMIT).get();
  const rows = snap.docs.map((d) => {
    const e = d.data();
    return {
      id: d.id,
      type: e.type,
      amount_kobo: Number(e.amountKobo || 0),
      amount_naira: nairaOf(Number(e.amountKobo || 0)),
      signed_kobo: Number(e.signedKobo || 0),
      source: e.source || null,
      reason: e.reason || null,
      ref_type: e.refType || null,
      ref_id: e.refId || null,
      expires_at: toIso(e.expiresAt),
      created_at: toIso(e.createdAt),
      _sort: dateOf(e.createdAt)?.getTime() || 0,
    };
  }).sort((a, b) => b._sort - a._sort);
  const total = rows.length;
  return {
    rows: rows.slice((page - 1) * limit, page * limit).map(({ _sort, ...row }) => row),
    pagination: { page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) },
    truncated: snap.size >= QUERY_LIMIT,
  };
}


/* ---------------- wallet deposit (fund) ---------------- */

function depositView(id, d) {
  return {
    id,
    reference: id,
    uid: d.uid,
    amount_kobo: Number(d.amountKobo || 0),
    amount_naira: nairaOf(Number(d.amountKobo || 0)),
    status: d.status,
    test_mode: d.testMode === true,
    authorization_url: d.authorizationUrl || null,
    created_at: toIso(d.createdAt),
    credited_at: toIso(d.creditedAt),
  };
}

async function listDeposits(uid) {
  const snap = await fb.db.collection('walletDeposits').where('uid', '==', uid).limit(100).get();
  return snap.docs.map((d) => depositView(d.id, d.data()))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

/**
 * Start a wallet deposit: pending record first, then Paystack checkout.
 * Same idempotency key + amount reuses the pending checkout; a paid
 * superseded checkout still credits via webhook/verify, never stranded.
 */
async function initializeDeposit(uid, { amountKobo, email, idempotencyKey = null } = {}) {
  const amount = assertKobo(amountKobo, 'amount_kobo', { min: 1 });
  if (amount < MIN_DEPOSIT_KOBO) {
    throw new ApiError(400, `Minimum wallet deposit is NGN ${MIN_DEPOSIT_KOBO / 100}.`, 'DEPOSIT_TOO_SMALL', { min_kobo: MIN_DEPOSIT_KOBO });
  }
  if (amount > MAX_DEPOSIT_KOBO) {
    throw new ApiError(400, `Maximum wallet deposit is NGN ${MAX_DEPOSIT_KOBO / 100} per deposit.`, 'DEPOSIT_TOO_LARGE', { max_kobo: MAX_DEPOSIT_KOBO });
  }
  const receiptEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receiptEmail)) throw new ApiError(400, 'Enter an email address for your Paystack receipt.', 'EMAIL_REQUIRED');
  const { PaystackService } = require('./paystack');
  if (!PaystackService.hasKey()) throw new ApiError(503, 'Payments are not configured on this server.', 'PAYSTACK_NOT_CONFIGURED');
  const reference = idempotencyKey
    ? safeId(`wallet_deposit_${uid}_${idempotencyKey}`)
    : `wallet_deposit_${crypto.randomBytes(12).toString('hex')}`;
  const ref = fb.db.collection('walletDeposits').doc(reference);
  const existing = await ref.get();
  if (existing.exists) {
    const d = existing.data();
    if (d.uid !== uid || Number(d.amountKobo) !== amount) {
      throw new ApiError(409, 'This idempotency key was used for a different deposit.', 'DEPOSIT_CONFLICT');
    }
    if (d.status === 'success') return { ...depositView(reference, d), already_credited: true };
    if (d.authorizationUrl) return depositView(reference, d);
  }
  // Claim the pending record BEFORE Paystack so a fast webhook always
  // finds it and a failed write can never strand a paid charge.
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const d = snap.data();
      if (d.uid !== uid || Number(d.amountKobo) !== amount) {
        throw new ApiError(409, 'This idempotency key was used for a different deposit.', 'DEPOSIT_CONFLICT');
      }
      return;
    }
    tx.set(ref, {
      uid, amountKobo: amount, status: 'pending', receiptEmail,
      testMode: !PaystackService.isLiveMode(),
      authorizationUrl: null, accessCode: null,
      createdAt: now(), updatedAt: now(), creditedAt: null,
    });
  });
  const frontend = (process.env.FRONTEND_URL || 'https://myartiva.app').replace(/\/$/, '');
  const init = await PaystackService.initializePayment({
    email: receiptEmail,
    amountInKobo: amount,
    reference,
    metadata: { type: 'wallet_deposit', uid },
    callbackUrl: `${frontend}/wallet?wallet_deposit=${encodeURIComponent(reference)}`,
  });
  let record = null;
  await fb.db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? snap.data() : {};
    if (current.status === 'success') { record = current; return; }
    record = {
      ...current,
      uid, amountKobo: amount, status: 'pending', receiptEmail,
      testMode: !PaystackService.isLiveMode(),
      authorizationUrl: init.authorization_url || null,
      accessCode: init.access_code || null,
      updatedAt: now(), creditedAt: current.creditedAt || null,
    };
    tx.set(ref, record, { merge: true });
  });
  return depositView(reference, record);
}

/**
 * Credit a paid deposit exactly once. Webhook and verify may race:
 * the status claim transaction plus grantCredit idempotency key mean
 * the second caller is a replay, never a second credit.
 */
async function confirmDeposit(reference, paystackData = {}) {
  const ref = fb.db.collection('walletDeposits').doc(reference);
  const snap = await ref.get();
  if (!snap.exists) return { handled: false };
  const deposit = snap.data();
  if (paystackData.status && paystackData.status !== 'success') {
    if (['failed', 'abandoned', 'reversed'].includes(paystackData.status) && deposit.status === 'pending') {
      await ref.set({ status: 'failed', updatedAt: now() }, { merge: true });
    }
    return { handled: true, processed: true, status: paystackData.status, deposit: depositView(reference, { ...deposit, status: 'failed' }) };
  }
  const paidKobo = Number(paystackData.amount);
  if (!Number.isFinite(paidKobo) || paidKobo !== Number(deposit.amountKobo)) {
    throw new ApiError(409, 'Paid amount does not match this wallet deposit.', 'DEPOSIT_AMOUNT_MISMATCH');
  }
  if (paystackData.currency && paystackData.currency !== 'NGN') {
    throw new ApiError(409, 'Wallet deposits are NGN only.', 'DEPOSIT_CURRENCY_MISMATCH');
  }
  if (deposit.status === 'success') {
    return { handled: true, processed: true, status: 'success', already_credited: true, deposit: depositView(reference, deposit) };
  }
  await grantCredit({
    uid: deposit.uid,
    amountKobo: Number(deposit.amountKobo),
    reason: 'Wallet deposit',
    source: 'deposit',
    refType: 'wallet_deposit',
    refId: reference,
    expiryDays: 0,
    idempotencyKey: `deposit_${reference}`,
  });
  await fb.db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (fresh.exists && fresh.data().status !== 'success') {
      tx.set(ref, { status: 'success', creditedAt: now(), updatedAt: now() }, { merge: true });
    }
  });
  const after = await ref.get();
  return { handled: true, processed: true, status: 'success', deposit: depositView(reference, after.data()) };
}

async function verifyDeposit(uid, reference) {
  const ref = fb.db.collection('walletDeposits').doc(reference);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'Wallet deposit not found', 'DEPOSIT_NOT_FOUND');
  const deposit = snap.data();
  if (deposit.uid !== uid) throw new ApiError(403, 'You do not have access to this deposit.', 'PERMISSION_DENIED');
  if (deposit.status === 'success') return { status: 'success', already_credited: true, deposit: depositView(reference, deposit) };
  const { PaystackService } = require('./paystack');
  const data = await PaystackService.verifyTransaction(reference);
  const result = await confirmDeposit(reference, data);
  return { status: data.status, deposit: result.deposit };
}

/** Webhook entry: charge.success for wallet_deposit references only. */
async function handleDepositWebhookEvent(event) {
  const reference = event?.data?.reference || '';
  const metaType = event?.data?.metadata?.type;
  if (event?.event !== 'charge.success' || !(String(reference).startsWith('wallet_deposit_') || metaType === 'wallet_deposit')) {
    return { handled: false };
  }
  return confirmDeposit(reference, event.data);
}

/** Cron: expire due lots across users + release expired checkout reservations. */
async function runWalletMaintenance(at = new Date()) {
  const lotsSnap = await fb.db.collection('walletLots').limit(QUERY_LIMIT).get();
  const uids = new Set();
  lotsSnap.forEach((doc) => {
    const lot = doc.data();
    const expiresAt = dateOf(lot.expiresAt);
    if (expiresAt && expiresAt <= at && Number(lot.remainingKobo || 0) > Number(lot.reservedKobo || 0)) {
      uids.add(lot.uid);
    }
  });
  let expiredKobo = 0;
  for (const uid of uids) {
    const result = await withLock(walletLockKey(uid), () => expireDueLotsLocked(uid, at)).catch(() => ({ expiredKobo: 0 }));
    expiredKobo += result.expiredKobo || 0;
  }
  const reservationsSnap = await fb.db.collection('walletReservations').limit(QUERY_LIMIT).get();
  const expiredReferences = [];
  reservationsSnap.forEach((doc) => {
    const r = doc.data();
    const expiresAt = dateOf(r.expiresAt);
    if (r.status === 'reserved' && expiresAt && expiresAt <= at) expiredReferences.push(doc.id);
  });
  return { expiredKobo, usersExpired: uids.size, expiredReservationReferences: expiredReferences };
}

module.exports = {
  WalletService: {
    grantCredit,
    reserveForCheckout,
    loadReservationForTx,
    applyConfirmInTx,
    releaseReservation,
    getWallet,
    getHistory,
    runWalletMaintenance,
    registerBank,
    loadBank,
    bankView,
    requestWithdrawal,
    listWithdrawals,
    listAdminWithdrawals,
    decideWithdrawal,
    handleWithdrawalTransferEvent,
    initializeDeposit,
    confirmDeposit,
    verifyDeposit,
    listDeposits,
    handleDepositWebhookEvent,
    MIN_DEPOSIT_KOBO,
    MAX_DEPOSIT_KOBO,
    isWithdrawableSource,
    WITHDRAWABLE_SOURCES,
    summarizeLots,
    defaultExpiryDays,
    checkoutHoldMinutes,
  },
  withLock,
  withLocks,
  walletLockKey,
  assertKobo,
  safeId,
  MAX_GRANT_KOBO,
};
