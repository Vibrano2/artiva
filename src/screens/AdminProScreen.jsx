import React, { useCallback, useEffect, useState } from 'react';
import { Crown } from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Admin Artiva Pro subscriptions: list + lifecycle counts, comped grant
 * and revoke. Both actions require a reason and are audit-logged
 * server-side. Revoke returns the artisan to Free; no data is deleted.
 */
export function AdminProScreen() {
  const { showToast } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [grantUid, setGrantUid] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [grantDays, setGrantDays] = useState('');
  const [busyUid, setBusyUid] = useState(null);

  const load = useCallback(async (q = '') => {
    setLoading(true);
    setLoadError('');
    try {
      setData(await ApiService.getAdminProSubscriptions({ search: q }));
    } catch (err) {
      setLoadError(err?.message || 'Pro subscriptions could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { void load(); }, [load]);

  const grant = async (uid) => {
    const reason = grantReason.trim();
    if (!uid.trim() || reason.length < 3) {
      showToast('Artisan UID and a reason (recorded in the audit log) are required.', 'error');
      return;
    }
    setBusyUid(uid);
    try {
      await ApiService.grantPro(uid.trim(), {
        reason,
        days: grantDays ? Number(grantDays) : undefined,
      });
      showToast('Artiva Pro granted (comped).', 'success');
      setGrantUid('');
      setGrantReason('');
      setGrantDays('');
      await load(search);
    } catch (err) {
      showToast(err?.message || 'Grant failed.', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const revoke = async (row) => {
    const reason = window.prompt(
      `Revoke Artiva Pro for ${row.artisan_name || row.artisan_id}? Reason (audit-logged):`,
    );
    if (!reason || reason.trim().length < 3) return;
    setBusyUid(row.artisan_id);
    try {
      await ApiService.revokePro(row.artisan_id, { reason: reason.trim() });
      showToast('Artiva Pro revoked; artisan is back on Free.', 'success');
      await load(search);
    } catch (err) {
      showToast(err?.message || 'Revoke failed.', 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const counts = data?.counts || {};
  const config = data?.config;

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Artiva Pro subscriptions" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-5 space-y-5">
        {loadError && (
          <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center space-y-3">
            <p className="text-sm font-bold text-red-700">{loadError}</p>
            <button type="button" onClick={() => load()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
          </div>
        )}
        <section className="bg-slate-900 text-white p-6 rounded-3xl">
          <div className="flex items-center gap-2">
            <Crown className="w-6 h-6 text-amber-400" />
            <h1 className="text-xl font-bold">Artiva Pro</h1>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            {config?.subscribe_enabled
              ? `Subscribing is live at ₦${Number(config.price_naira).toLocaleString('en-NG')} per ${config.period_days} days.`
              : 'Subscribing is not available yet: '
                + (config?.unavailable_reason === 'paystack_not_configured'
                  ? 'Paystack is not configured on this server.'
                  : 'the Pro price (owner decision) has not been set.')
                + ' Comped grants below still work.'}
          </p>
          <div className="grid grid-cols-2 min-[420px]:grid-cols-4 gap-2 mt-4 text-center">
            {[
              ['Entitled', counts.entitled],
              ['Active', counts.active],
              ['Past due', counts.past_due],
              ['Total', counts.total],
            ].map(([label, value]) => (
              <div key={label} className="bg-white/10 rounded-2xl py-2.5 px-1">
                <p className="font-bold">{loading ? '…' : (value ?? 0)}</p>
                <p className="text-xs uppercase tracking-wide text-slate-300">{label}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-[#0E3B40]">Grant comped Pro</h2>
          <input
            value={grantUid}
            onChange={(e) => setGrantUid(e.target.value)}
            placeholder="Artisan UID"
            className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm"
          />
          <input
            value={grantReason}
            onChange={(e) => setGrantReason(e.target.value)}
            placeholder="Reason (required, audit-logged)"
            className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm"
          />
          <input
            value={grantDays}
            onChange={(e) => setGrantDays(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder={`Days (default ${config?.period_days || 30})`}
            inputMode="numeric"
            className="w-full border border-slate-300 rounded-xl px-3 py-2.5 text-sm"
          />
          <button
            type="button"
            disabled={busyUid !== null}
            onClick={() => void grant(grantUid)}
            className="w-full py-3 rounded-2xl bg-[#147A84] hover:bg-[#0E5C63] disabled:opacity-50 text-white text-sm font-bold btn-press"
          >
            Grant Pro
          </button>
        </section>

        <section className="space-y-3">
          <div className="flex gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, trade or UID"
              className="flex-1 border border-slate-300 rounded-xl px-3 py-2.5 text-sm bg-white"
            />
            <button
              type="button"
              onClick={() => void load(search)}
              className="px-4 rounded-xl bg-slate-900 text-white text-sm font-bold btn-press"
            >
              Search
            </button>
          </div>
          {loading ? <SkeletonLoader type="metrics" /> : loadError ? null : (
            (data?.subscriptions || []).length === 0 ? (
              <p className="text-sm text-slate-600 bg-white border border-slate-200 rounded-2xl p-4">
                No Artiva Pro subscriptions{search ? ' match that search' : ' yet'}.
              </p>
            ) : data.subscriptions.map((row) => (
              <article key={row.artisan_id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold text-[#0E3B40] text-sm">
                    {row.artisan_name || row.artisan_id}
                    {row.trade ? <span className="text-slate-600 font-medium"> · {row.trade}</span> : null}
                  </p>
                  <span className={`text-xs font-extrabold uppercase px-2 py-0.5 rounded-full border ${
                    row.entitled
                      ? 'bg-amber-50 text-amber-900 border-amber-300'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}>
                    {row.status.replaceAll('_', ' ')}
                  </span>
                </div>
                <p className="text-xs text-slate-600 break-all">{row.artisan_id}</p>
                <p className="text-xs text-slate-600">
                  {row.comped ? 'Comped grant' : 'Paid subscription'}
                  {row.current_period_end ? ` · period ends ${formatDate(row.current_period_end)}` : ''}
                  {row.entitled_until ? ` · benefits until ${formatDate(row.entitled_until)}` : ''}
                  {row.cancel_at_period_end ? ' · cancels at period end' : ''}
                </p>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyUid !== null}
                    onClick={() => { setGrantUid(row.artisan_id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                    className="flex-1 py-2 rounded-xl border border-[#147A84]/40 text-[#0E5C63] text-xs font-bold disabled:opacity-50 btn-press"
                  >
                    Grant / extend
                  </button>
                  {row.status !== 'revoked' && (
                    <button
                      type="button"
                      disabled={busyUid !== null}
                      onClick={() => void revoke(row)}
                      className="flex-1 py-2 rounded-xl border border-red-300 text-red-700 text-xs font-bold disabled:opacity-50 btn-press"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              </article>
            ))
          )}
        </section>
      </main>
    </div>
  );
}
