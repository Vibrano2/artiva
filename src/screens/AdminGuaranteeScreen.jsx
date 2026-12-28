import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';
import { ShieldCheck } from 'lucide-react';

function ClaimAdminCard({ claim, onChanged, showToast }) {
  const [reason, setReason] = useState('');
  const [partialNaira, setPartialNaira] = useState('');
  const [method, setMethod] = useState('manual_transfer');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState('');
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [busy, setBusy] = useState(false);
  const undecided = ['open', 'under_review'].includes(claim.status);
  const approved = ['approved', 'partially_approved'].includes(claim.status);

  const run = async (fn, success) => {
    setBusy(true);
    try {
      await fn();
      showToast(success, 'success');
      await onChanged();
    } catch (err) {
      showToast(err.message || 'Action failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold text-sm text-[#0E3B40] capitalize">{claim.category} claim · {formatKobo(claim.claimed_amount_kobo)}</p>
          <p className="text-xs text-slate-600 break-all">
            {claim.id} · job {claim.job_id}<br />
            client {claim.client_id} · artisan {claim.artisan_id}
          </p>
        </div>
        <span className="px-2 py-0.5 text-xs font-extrabold rounded-full bg-[#E8F5F6] text-[#0E5C63] shrink-0">
          {claim.status.replaceAll('_', ' ')}
        </span>
      </div>
      <p className="text-sm text-slate-600">{claim.description}</p>
      <p className="text-xs text-slate-600">
        Levy {formatKobo(claim.levy_kobo)} ({claim.levy_percent}%) · cap {formatKobo(claim.cap_kobo)} ·
        job value {formatKobo(claim.job_value_kobo)} · deadline {String(claim.claim_deadline || '').slice(0, 10)}
      </p>
      {claim.evidence?.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {claim.evidence.map((item) => (
            <a key={item.index} href={item.url} target="_blank" rel="noreferrer" className="text-xs font-bold text-[#147A84] underline">
              Evidence {item.index + 1} ({item.uploaded_by})
            </a>
          ))}
        </div>
      )}
      {(claim.responses || []).map((r, i) => (
        <div key={`${r.at}-${i}`} className="bg-[#F4F8F8] rounded-xl p-3 text-xs text-slate-600">
          <strong className="capitalize text-[#0E3B40]">{r.role}</strong>
          <p className="mt-1">{r.message}</p>
        </div>
      ))}
      {(claim.timeline || []).length > 0 && (
        <ol className="text-xs text-slate-600 space-y-1 border-t border-slate-100 pt-2">
          {claim.timeline.map((entry, i) => (
            <li key={`${entry.at}-${i}`}>
              {String(entry.at).slice(0, 10)}, {entry.action.replaceAll('_', ' ')}
              {entry.reason ? `: ${entry.reason}` : ''}
            </li>
          ))}
        </ol>
      )}

      {undecided && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          {claim.status === 'open' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => ApiService.reviewGuaranteeClaim(claim.id), 'Claim under review.')}
              className="w-full py-2.5 bg-[#E8F5F6] text-[#0E5C63] text-xs font-extrabold rounded-xl disabled:opacity-50"
            >
              Mark under review
            </button>
          )}
          <label className="block text-xs font-bold text-slate-600">
            Decision reason (required, shown to both parties)
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
            />
          </label>
          <label className="block text-xs font-bold text-slate-600">
            Partial approval amount (₦, only for partial)
            <input
              type="number"
              min="0"
              inputMode="decimal"
              value={partialNaira}
              onChange={(e) => setPartialNaira(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={() => run(
                () => ApiService.decideGuaranteeClaim(claim.id, { outcome: 'approve_full', reason }),
                'Claim approved in full. Record the payout next.',
              )}
              className="py-2.5 bg-emerald-700 text-white text-xs font-bold rounded-xl disabled:opacity-50"
            >
              Approve full
            </button>
            <button
              type="button"
              disabled={busy || !reason.trim() || !(Number(partialNaira) > 0)}
              onClick={() => run(
                () => ApiService.decideGuaranteeClaim(claim.id, {
                  outcome: 'approve_partial',
                  reason,
                  approved_amount_kobo: Math.round(Number(partialNaira) * 100),
                }),
                'Claim partially approved. Record the payout next.',
              )}
              className="py-2.5 bg-amber-700 text-white text-xs font-bold rounded-xl disabled:opacity-50"
            >
              Approve partial
            </button>
            <button
              type="button"
              disabled={busy || !reason.trim()}
              onClick={() => run(
                () => ApiService.decideGuaranteeClaim(claim.id, { outcome: 'reject', reason }),
                'Claim rejected.',
              )}
              className="py-2.5 bg-red-600 text-white text-xs font-bold rounded-xl disabled:opacity-50"
            >
              Reject
            </button>
          </div>
        </div>
      )}

      {approved && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <p className="text-xs font-bold text-[#0E3B40]">
            Record payout of {formatKobo(claim.decision?.approvedAmountKobo || 0)}
          </p>
          <label className="block text-xs font-bold text-slate-600">
            Method
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
            >
              <option value="manual_transfer">Manual transfer (already sent by admin)</option>
              <option value="wallet_credit">Artiva wallet credit</option>
            </select>
          </label>
          {method === 'manual_transfer' && (
            <>
              <label className="block text-xs font-bold text-slate-600">
                Transfer reference
                <input
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-bold text-slate-600">
                Transfer date
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <p className="text-xs text-slate-600">
                Recording only, the system does not send this transfer. Enter the reference
                and date of the transfer you actually made.
              </p>
            </>
          )}
          <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <input
              type="checkbox"
              checked={override}
              onChange={(e) => setOverride(e.target.checked)}
              className="w-4 h-4 accent-[#147A84]"
            />
            Override fund-balance guard (only if payout exceeds the fund balance)
          </label>
          {override && (
            <label className="block text-xs font-bold text-slate-600">
              Override reason (required, audit-logged)
              <input
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
              />
            </label>
          )}
          <button
            type="button"
            disabled={busy
              || (method === 'manual_transfer' && (!reference.trim() || !date))
              || (override && !overrideReason.trim())}
            onClick={() => run(
              () => ApiService.payoutGuaranteeClaim(claim.id, {
                method,
                ...(method === 'manual_transfer' ? { reference: reference.trim(), date } : {}),
                ...(override ? { override: true, override_reason: overrideReason.trim() } : {}),
              }),
              'Payout recorded.',
            )}
            className="w-full py-2.5 bg-[#147A84] text-white text-xs font-extrabold rounded-xl disabled:opacity-50"
          >
            Record payout
          </button>
        </div>
      )}
    </article>
  );
}

export function AdminGuaranteeScreen() {
  const { showToast, t } = useApp();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adjustNaira, setAdjustNaira] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setDashboard(await ApiService.getAdminGuaranteeDashboard());
    } catch (err) {
      setError(err.message || 'Guarantee dashboard could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const adjust = async () => {
    setBusy(true);
    try {
      await ApiService.adjustGuaranteeFund({
        amount_kobo: Math.round(Number(adjustNaira) * 100),
        reason: adjustReason.trim(),
      });
      showToast('Fund adjustment recorded.', 'success');
      setAdjustNaira('');
      setAdjustReason('');
      await load();
    } catch (err) {
      showToast(err.message || 'Adjustment failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const metrics = dashboard ? [
    ['Fund balance', formatKobo(dashboard.balance_kobo)],
    ['Levies in', `${formatKobo(dashboard.levies_in_kobo)} (${dashboard.levy_count})`],
    ['Levy refunds', `${formatKobo(dashboard.levy_refunds_kobo)} (${dashboard.levy_refund_count})`],
    ['Claims paid', `${formatKobo(dashboard.claims_paid_kobo)} (${dashboard.claims_paid_count})`],
    ['Open-claim liability', formatKobo(dashboard.liability_kobo)],
    ['Open claims', dashboard.open_claims],
    ['Levy-paid jobs', dashboard.levy_paid_jobs],
    ['Claim rate', `${Math.round(dashboard.claim_rate * 1000) / 10}%`],
  ] : [];

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('guarantee.adminTitle')} backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4 animate-fade-in">
        <h1 className="text-xl font-bold text-[#0E3B40]">Guarantee fund</h1>
        {error && (
          <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center space-y-3">
            <p className="text-sm font-bold text-red-700">{error}</p>
            <button type="button" onClick={() => load()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
          </div>
        )}
        {loading ? <SkeletonLoader type="metrics" /> : dashboard && (
          <>
            <div className={`p-4 rounded-2xl border flex gap-3 ${dashboard.config.active ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-200'}`}>
              <ShieldCheck className="w-5 h-5 text-[#147A84] shrink-0" />
              <p className="text-xs text-slate-700 leading-relaxed">
                {dashboard.config.active
                  ? `Guarantee ACTIVE: ${dashboard.config.levy_percent}% client levy, cap ${formatKobo(dashboard.config.cap_kobo)} per job, ${dashboard.config.claim_window_days}-day claim window.`
                  : 'Guarantee is OFF (GUARANTEE_LEVY_PERCENT unset/0): no levy is charged and no coverage is promised. Set the env vars in docs/GUARANTEE.md to enable.'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {metrics.map(([label, value]) => (
                <div key={label} className="bg-white p-4 rounded-2xl border border-slate-200">
                  <p className="text-xs text-slate-600">{label}</p>
                  <p className="font-extrabold text-[#0E3B40]">{value}</p>
                </div>
              ))}
            </div>

            <section className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
              <h2 className="font-bold text-sm text-[#0E3B40]">Fund adjustment</h2>
              <label className="block text-xs font-bold text-slate-600">
                Amount (₦, negative for a correction)
                <input
                  type="number"
                  inputMode="decimal"
                  value={adjustNaira}
                  onChange={(e) => setAdjustNaira(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-bold text-slate-600">
                Reason (required)
                <input
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                />
              </label>
              <button
                type="button"
                onClick={adjust}
                disabled={busy || !Number(adjustNaira) || !adjustReason.trim()}
                className="min-h-[44px] w-full py-2.5 bg-[#147A84] text-white text-xs font-extrabold rounded-xl disabled:opacity-50"
              >
                Record adjustment
              </button>
            </section>

            <h2 className="font-bold text-[#0E3B40] text-sm">Claims queue ({dashboard.queue.length})</h2>
            {dashboard.queue.length === 0 ? (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-600">
                No open guarantee claims.
              </div>
            ) : dashboard.queue.map((claim) => (
              <ClaimAdminCard key={claim.id} claim={claim} onChanged={load} showToast={showToast} />
            ))}

            <section className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-2">
              <h2 className="font-bold text-sm text-[#0E3B40]">Fund ledger (append-only)</h2>
              {dashboard.ledger.length === 0 ? (
                <p className="text-xs text-slate-600">No ledger entries yet.</p>
              ) : dashboard.ledger.map((entry) => (
                <div key={entry.id} className="flex justify-between gap-3 text-xs border-b border-slate-100 pb-2">
                  <span className="text-slate-600">
                    <strong className="text-[#0E3B40]">{entry.type.replaceAll('_', ' ')}</strong>
                    {entry.reason ? `, ${entry.reason}` : ''}
                    {entry.override ? ' (balance override)' : ''}
                    <span className="block text-xs text-slate-600">
                      {String(entry.created_at || '').slice(0, 10)}
                      {entry.job_id ? ` · job ${entry.job_id}` : ''}
                      {entry.claim_id ? ` · claim ${entry.claim_id}` : ''}
                    </span>
                  </span>
                  <span className={`font-bold shrink-0 ${entry.signed_kobo >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    {entry.signed_kobo >= 0 ? '+' : '−'}{formatKobo(Math.abs(entry.signed_kobo))}
                  </span>
                </div>
              ))}
              {dashboard.truncated && (
                <p className="text-xs text-amber-700">Ledger query bound reached, figures may be partial.</p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
