import React, { useCallback, useEffect, useState } from 'react';
import { Gift, Plus, Tag, Wallet } from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal';
const labelClass = 'block text-xs font-bold text-slate-600';

function promoSummary(promo) {
  const value = promo.type === 'percent'
    ? `${promo.percent}% off job value${promo.max_discount_kobo ? ` (max ${formatKobo(promo.max_discount_kobo)})` : ''}`
    : `${formatKobo(promo.amount_kobo)} off`;
  const parts = [value];
  if (promo.trade) parts.push(promo.trade);
  if (promo.first_job_only) parts.push('first job only');
  if (promo.min_job_value_kobo) parts.push(`min job ${formatKobo(promo.min_job_value_kobo)}`);
  if (promo.per_user_limit) parts.push(`${promo.per_user_limit}/user`);
  if (promo.total_limit) parts.push(`${promo.redeemed_count + promo.held_count}/${promo.total_limit} used`);
  else parts.push(`${promo.redeemed_count} redeemed`);
  if (promo.ends_at) parts.push(`ends ${new Date(promo.ends_at).toLocaleDateString('en-NG')}`);
  return parts.join(' · ');
}

export function AdminPromosScreen() {
  const { showToast } = useApp();
  const [promos, setPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    code: '', type: 'percent', percent: '10', amount_naira: '',
    max_discount_naira: '', min_job_value_naira: '', trade: '',
    first_job_only: false, per_user_limit: '1', total_limit: '',
    starts_at: '', ends_at: '',
  });
  const [withdrawals, setWithdrawals] = useState([]);
  const [grant, setGrant] = useState({ uid: '', amount_naira: '', reason: '', expiry_days: '' });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [promoList, withdrawalList] = await Promise.all([
        ApiService.getAdminPromos(),
        ApiService.getAdminWithdrawals().catch(() => []),
      ]);
      setPromos(promoList);
      setWithdrawals(withdrawalList);
    } catch (err) {
      setError(err?.message || 'Promos could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const setField = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const createPromo = async () => {
    setBusy(true);
    try {
      const payload = {
        code: form.code.trim().toUpperCase(),
        type: form.type,
        ...(form.type === 'percent'
          ? { percent: Number(form.percent) }
          : { amount_kobo: Math.round(Number(form.amount_naira) * 100) }),
        ...(form.max_discount_naira
          ? { max_discount_kobo: Math.round(Number(form.max_discount_naira) * 100) } : {}),
        ...(form.min_job_value_naira
          ? { min_job_value_kobo: Math.round(Number(form.min_job_value_naira) * 100) } : {}),
        ...(form.trade.trim() ? { trade: form.trade.trim() } : {}),
        first_job_only: form.first_job_only,
        ...(form.per_user_limit ? { per_user_limit: Number(form.per_user_limit) } : {}),
        ...(form.total_limit ? { total_limit: Number(form.total_limit) } : {}),
        ...(form.starts_at ? { starts_at: new Date(form.starts_at).toISOString() } : {}),
        ...(form.ends_at ? { ends_at: new Date(form.ends_at).toISOString() } : {}),
        active: true,
      };
      await ApiService.createPromo(payload);
      showToast(`Promo ${payload.code} created.`, 'success');
      setForm((prev) => ({ ...prev, code: '' }));
      await load();
    } catch (err) {
      showToast(err?.message || 'Promo could not be created.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const togglePromo = async (promo) => {
    setBusy(true);
    try {
      await ApiService.updatePromo(promo.code, { active: !promo.active });
      showToast(`Promo ${promo.code} ${promo.active ? 'deactivated' : 'activated'}.`, 'success');
      await load();
    } catch (err) {
      showToast(err?.message || 'Promo could not be updated.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const grantCredit = async () => {
    setBusy(true);
    try {
      const result = await ApiService.grantWalletCredit({
        uid: grant.uid.trim(),
        amountKobo: Math.round(Number(grant.amount_naira) * 100),
        reason: grant.reason.trim(),
        expiryDays: grant.expiry_days ? Number(grant.expiry_days) : undefined,
      });
      showToast(`Granted ${formatKobo(result.amount_kobo)} wallet credit.`, 'success');
      setGrant({ uid: '', amount_naira: '', reason: '', expiry_days: '' });
    } catch (err) {
      showToast(err?.message || 'Credit could not be granted.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const decide = async (withdrawal, approve) => {
    setBusy(true);
    try {
      const result = await ApiService.decideWithdrawal(withdrawal.id, approve);
      showToast(`Withdrawal ${result.status.replace(/_/g, ' ')}.`, 'success');
      await load();
    } catch (err) {
      showToast(err?.message || 'Withdrawal could not be decided.', 'error');
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Promos & wallet" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-4">
        <h1 className="text-xl font-bold text-[#0E3B40]">Promos and wallet</h1>
        <section className="bg-[#0E3B40] text-white p-5 rounded-3xl shadow-card space-y-3 border border-white/10">
          <h2 className="flex items-center gap-2 font-extrabold">
            <Wallet className="w-5 h-5 text-[#16D4C6]" /> Wallet withdrawals
          </h2>
          <p className="text-xs text-teal-100">
            Refund, referral and guarantee credit only. Promo credit is spend-only.
            Approving in Paystack test mode sends no real transfer.
          </p>
          {withdrawals.length === 0 ? (
            <p className="text-sm text-teal-100">No withdrawal requests yet.</p>
          ) : withdrawals.map((w) => (
            <div key={w.id} className="bg-white/10 rounded-2xl p-3 flex items-center justify-between gap-3">
              <span className="min-w-0 text-sm">
                <span className="block font-extrabold">{formatKobo(w.amount_kobo)} · {w.status.replace(/_/g, ' ')}</span>
                <span className="block text-xs text-teal-100 truncate">
                  {w.uid} · {w.bank?.account_name || ''} ••••{w.bank?.account_number_last4 || ''}
                </span>
              </span>
              {w.status === 'pending_approval' && (
                <span className="flex gap-2 shrink-0">
                  <button type="button" disabled={busy} onClick={() => decide(w, true)} className="px-3 py-2 bg-white text-[#0E3B40] text-xs font-extrabold rounded-xl disabled:opacity-50">Approve</button>
                  <button type="button" disabled={busy} onClick={() => decide(w, false)} className="px-3 py-2 bg-white/15 text-white text-xs font-extrabold rounded-xl disabled:opacity-50">Reject</button>
                </span>
              )}
            </div>
          ))}
        </section>
        <section className="bg-white p-5 rounded-3xl border border-slate-200 shadow-card space-y-3">
          <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40]">
            <Plus className="w-5 h-5 text-[#147A84]" /> Create promo code
          </h2>
          <p className="text-xs text-slate-600">
            Discounts are platform-funded: the artisan is paid in full and platform
            revenue falls by the discount on settlement.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Code
              <input className={`${inputClass} uppercase`} value={form.code} onChange={setField('code')} placeholder="WELCOME10" />
            </label>
            <label className={labelClass}>
              Type
              <select className={inputClass} value={form.type} onChange={setField('type')}>
                <option value="percent">Percent off job value</option>
                <option value="fixed">Fixed amount off</option>
              </select>
            </label>
            {form.type === 'percent' ? (
              <label className={labelClass}>
                Percent (1-100)
                <input type="number" min="1" max="100" className={inputClass} value={form.percent} onChange={setField('percent')} />
              </label>
            ) : (
              <label className={labelClass}>
                Amount (₦)
                <input type="number" min="0" className={inputClass} value={form.amount_naira} onChange={setField('amount_naira')} />
              </label>
            )}
            <label className={labelClass}>
              Max discount (₦, optional)
              <input type="number" min="0" className={inputClass} value={form.max_discount_naira} onChange={setField('max_discount_naira')} />
            </label>
            <label className={labelClass}>
              Min job value (₦, optional)
              <input type="number" min="0" className={inputClass} value={form.min_job_value_naira} onChange={setField('min_job_value_naira')} />
            </label>
            <label className={labelClass}>
              Trade (optional)
              <input className={inputClass} value={form.trade} onChange={setField('trade')} placeholder="Electricians" />
            </label>
            <label className={labelClass}>
              Per-user limit
              <input type="number" min="1" className={inputClass} value={form.per_user_limit} onChange={setField('per_user_limit')} />
            </label>
            <label className={labelClass}>
              Total limit (optional)
              <input type="number" min="1" className={inputClass} value={form.total_limit} onChange={setField('total_limit')} />
            </label>
            <label className={labelClass}>
              Starts (optional)
              <input type="datetime-local" className={inputClass} value={form.starts_at} onChange={setField('starts_at')} />
            </label>
            <label className={labelClass}>
              Ends (optional)
              <input type="datetime-local" className={inputClass} value={form.ends_at} onChange={setField('ends_at')} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm font-semibold text-[#0E3B40] cursor-pointer">
            <input type="checkbox" checked={form.first_job_only} onChange={setField('first_job_only')} className="w-5 h-5 accent-[#147A84]" />
            First job only
          </label>
          <button
            type="button"
            disabled={busy || !form.code.trim()}
            onClick={createPromo}
            className="min-h-[44px] w-full py-3.5 bg-[#147A84] hover:bg-[#0E5C63] text-white font-extrabold rounded-2xl disabled:opacity-50"
          >
            {busy ? 'Working…' : 'Create promo'}
          </button>
        </section>

        <section className="bg-white p-5 rounded-3xl border border-slate-200 shadow-card space-y-3">
          <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40]">
            <Tag className="w-5 h-5 text-[#147A84]" /> Promo codes
          </h2>
          {loading ? <SkeletonLoader type="metrics" /> : error ? (
            <div role="alert" className="text-sm text-red-700 space-y-2">
              <p>{error}</p>
              <button type="button" onClick={load} className="min-h-[44px] px-3 py-1.5 bg-[#147A84] text-white font-bold rounded-xl">Try again</button>
            </div>
          ) : promos.length === 0 ? (
            <p className="text-sm text-slate-600">No promo codes yet.</p>
          ) : promos.map((promo) => (
            <div key={promo.code} className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 first:border-0 first:pt-0">
              <span className="min-w-0">
                <span className="block font-extrabold text-[#0E3B40]">
                  {promo.code}
                  <span className={`ml-2 text-xs font-bold px-2 py-0.5 rounded-full ${promo.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                    {promo.active ? 'ACTIVE' : 'OFF'}
                  </span>
                </span>
                <span className="block text-xs text-slate-600">{promoSummary(promo)}</span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => togglePromo(promo)}
                className="shrink-0 px-3 py-2 bg-[#E8F5F6] text-[#0E5C63] text-xs font-extrabold rounded-xl disabled:opacity-50"
              >
                {promo.active ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          ))}
        </section>

        <section className="bg-white p-5 rounded-3xl border border-slate-200 shadow-card space-y-3">
          <h2 className="flex items-center gap-2 font-extrabold text-[#0E3B40]">
            <Wallet className="w-5 h-5 text-[#147A84]" /> Grant wallet credit
          </h2>
          <p className="text-xs text-slate-600">
            Ledger-recorded with your admin id and reason. Default expiry 90 days.
          </p>
          <label className={labelClass}>
            User UID
            <input className={inputClass} value={grant.uid} onChange={(e) => setGrant((g) => ({ ...g, uid: e.target.value }))} placeholder="Firebase UID" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              Amount (₦)
              <input type="number" min="0" className={inputClass} value={grant.amount_naira} onChange={(e) => setGrant((g) => ({ ...g, amount_naira: e.target.value }))} />
            </label>
            <label className={labelClass}>
              Expiry days (optional)
              <input type="number" min="1" max="365" className={inputClass} value={grant.expiry_days} onChange={(e) => setGrant((g) => ({ ...g, expiry_days: e.target.value }))} placeholder="90" />
            </label>
          </div>
          <label className={labelClass}>
            Reason (required, shown in history)
            <input className={inputClass} value={grant.reason} onChange={(e) => setGrant((g) => ({ ...g, reason: e.target.value }))} placeholder="Goodwill credit" />
          </label>
          <button
            type="button"
            disabled={busy || !grant.uid.trim() || !grant.amount_naira || !grant.reason.trim()}
            onClick={grantCredit}
            className="min-h-[44px] w-full py-3.5 bg-[#0E3B40] text-white font-extrabold rounded-2xl disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Gift className="w-4 h-4" /> {busy ? 'Working…' : 'Grant credit'}
          </button>
        </section>
      </main>
    </div>
  );
}
