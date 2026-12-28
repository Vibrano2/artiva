import React, { useCallback, useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

function DecisionForm({ dispute, onDone }) {
  const { showToast } = useApp();
  const money = dispute.money || {};
  const distributable = Number(money.distributable || 0);
  const [outcome, setOutcome] = useState(dispute.decision?.outcome || 'split');
  const [percent, setPercent] = useState(50);
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const artisanAmount = outcome === 'release' ? distributable
    : outcome === 'refund' ? 0
      : Math.round(distributable * (Number(percent) || 0)) / 100;
  const clientAmount = outcome === 'refund' ? Number(money.maxRefund || 0)
    : Math.round((distributable - artisanAmount) * 100) / 100;

  const act = async (fn, successMessage) => {
    setBusy(true);
    try {
      await fn();
      showToast(successMessage, 'success');
      await onDone();
    } catch (error) {
      showToast(error.message || 'Action failed.', 'error');
      setConfirming(false);
    } finally { setBusy(false); }
  };

  return (
    <div className="border-t border-slate-100 pt-3 space-y-2">
      <div className="grid grid-cols-3 gap-2">
        {[['release', 'Release to artisan'], ['refund', 'Refund client'], ['split', 'Split']].map(([value, label]) => (
          <button key={value} type="button" onClick={() => { setOutcome(value); setConfirming(false); }}
            className={`py-2 rounded-xl text-xs font-bold border ${
              outcome === value ? 'bg-[#147A84] text-white border-[#147A84]' : 'bg-slate-50 text-slate-700 border-slate-200'
            }`}>
            {label}
          </button>
        ))}
      </div>
      {outcome === 'split' && (
        <label className="block text-xs font-bold text-slate-600">
          Artisan share of distributable: {percent}%
          <input type="range" min="0" max="100" step="1" value={percent}
            onChange={(e) => { setPercent(e.target.value); setConfirming(false); }}
            className="w-full accent-[#147A84]" />
        </label>
      )}
      <div className="bg-slate-50 rounded-xl p-2.5 text-xs text-slate-700 space-y-0.5">
        <p>Held {naira(money.totalPaid)} · fee {naira(money.platformFee)} · commission {naira(money.commission)}
          {' '}· supplier disbursed {naira(money.proformaDisbursed)}</p>
        <p>Distributable <strong>{naira(distributable)}</strong></p>
        <p>Artisan receives <strong>{naira(artisanAmount)}</strong> · client receives <strong>{naira(clientAmount)}</strong></p>
      </div>
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required
        placeholder="Decision reason (sent to both parties)…"
        className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm focus:border-[#147A84] focus:outline-hidden" />
      {!confirming ? (
        <div className="flex gap-2">
          <button type="button" disabled={busy || !reason.trim()} onClick={() => setConfirming(true)}
            className="flex-1 py-2.5 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50">
            Execute decision
          </button>
          <button type="button" disabled={busy || !reason.trim()}
            onClick={() => act(() => ApiService.rejectDispute(dispute.id, reason), 'Dispute dismissed. Funds unfrozen.')}
            className="flex-1 py-2.5 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl disabled:opacity-50">
            Dismiss dispute
          </button>
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
          <p className="text-xs font-bold text-amber-900">
            Confirm: artisan {naira(artisanAmount)}, client {naira(clientAmount)}. This moves real money and cannot be undone.
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={busy}
              onClick={() => act(
                () => ApiService.decideDispute(dispute.id, {
                  outcome, reason, artisanPercent: outcome === 'split' ? Number(percent) : undefined,
                }),
                'Decision executed.',
              )}
              className="flex-1 py-2.5 bg-amber-700 text-white text-xs font-bold rounded-xl disabled:opacity-50">
              {busy ? 'Executing…' : 'Yes, move the money'}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}
              className="flex-1 py-2.5 bg-white text-slate-700 text-xs font-bold rounded-xl border border-slate-200">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminDisputeQueueScreen() {
  const { showToast } = useApp();
  const [queue, setQueue] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setQueue(await ApiService.getAdminDisputeQueue());
      setError(null);
    } catch (err) {
      setError(err.message || 'Dispute queue could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const review = async (id) => {
    try {
      await ApiService.reviewDispute(id);
      await load();
    } catch (err) {
      showToast(err.message || 'Could not mark under review.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Dispute queue" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-4">
        <div className="flex items-center gap-2">
          <Scale className="w-5 h-5 text-[#147A84]" />
          <h1 className="text-lg font-bold text-[#0E3B40]">Open disputes, oldest first</h1>
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">{error}</p>
        )}
        {queue === null && !error && <p className="text-sm text-slate-600">Loading…</p>}
        {queue?.length === 0 && (
          <p className="text-sm text-slate-600 bg-white border border-slate-200 rounded-2xl p-5 text-center">
            No open disputes. Funds are flowing normally.
          </p>
        )}
        {(queue || []).map((d) => (
          <article key={d.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-bold text-sm text-[#0E3B40] capitalize">
                  {d.reason_category.replaceAll('_', ' ')} · {d.money?.job?.trade || 'job'}
                </p>
                <p className="text-xs text-slate-600">
                  Opened by {d.opened_by_role} · {d.created_at ? new Date(d.created_at).toLocaleString() : ''}
                  {' '}· status {d.status.replaceAll('_', ' ')}
                </p>
              </div>
              {d.status === 'open' && (
                <button type="button" onClick={() => review(d.id)}
                  className="px-3 py-1.5 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl shrink-0">
                  Pick up
                </button>
              )}
            </div>
            <p className="text-xs text-slate-700">{d.description}</p>
            {d.money?.job?.description && (
              <p className="text-xs text-slate-600">Job: {d.money.job.description}</p>
            )}
            {(d.money?.proformas || []).length > 0 && (
              <p className="text-xs text-slate-600">
                Proformas: {d.money.proformas.map((p) => `${p.supplier_name} ${naira(p.total_amount)} (${p.payout_status})`).join(' · ')}
              </p>
            )}
            {d.evidence?.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {d.evidence.map((e) => (
                  <a key={e.index} href={e.url} target="_blank" rel="noopener noreferrer">
                    <img loading="lazy" decoding="async" src={e.url} alt={`Evidence ${e.index + 1}`} className="w-16 h-16 object-cover rounded-xl border border-slate-200" />
                  </a>
                ))}
              </div>
            )}
            {(d.responses || []).map((r, i) => (
              <div key={i} className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600">{r.role}</p>
                <p className="text-xs text-slate-700 mt-0.5">{r.message}</p>
              </div>
            ))}
            {d.status === 'pending_execution' ? (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
                <p className="text-xs font-bold text-amber-900">
                  Decision ({d.decision?.outcome}) is executing
                  {d.execution_error ? `, last error: ${d.execution_error}` : ''}.
                  Retrying resumes safely without double-paying.
                </p>
                <DecisionForm dispute={d} onDone={load} />
              </div>
            ) : (
              <DecisionForm dispute={d} onDone={load} />
            )}
          </article>
        ))}
      </main>
    </div>
  );
}
