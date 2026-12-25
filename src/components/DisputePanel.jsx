import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ImagePlus, Lock, Scale } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService, DISPUTE_CATEGORIES } from '../services';

const OPEN_STATES = ['open', 'under_review', 'pending_execution'];
const STATUS_LABELS = {
  open: 'Open — funds frozen',
  under_review: 'Under review — funds frozen',
  pending_execution: 'Decision executing',
  resolved_release: 'Resolved — released to artisan',
  resolved_refund: 'Resolved — refunded to client',
  resolved_split: 'Resolved — split',
  rejected: 'Dismissed — funds unfrozen',
  withdrawn: 'Withdrawn — funds unfrozen',
};

const naira = (n) => `₦${Number(n || 0).toLocaleString()}`;

/**
 * Dispute entry + status for a job's participants. Shows the open dispute
 * (timeline, respond form, withdraw) or a raise-dispute form when escrow is
 * held. All state comes from the server; nothing is assumed locally.
 */
export function DisputePanel({ job }) {
  const { currentUser, showToast } = useApp();
  const jobId = job?.job_id || job?.id;
  const [disputes, setDisputes] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState(DISPUTE_CATEGORIES[0][0]);
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState([]);
  const [reply, setReply] = useState('');
  const [replyFiles, setReplyFiles] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!jobId) return;
    try {
      setDisputes(await ApiService.getDisputesForJob(jobId));
      setLoadError(null);
    } catch (error) {
      setLoadError(error.message || 'Disputes could not be loaded.');
    }
  }, [jobId]);

  useEffect(() => { void load(); }, [load]);

  if (!jobId) return null;
  const open = (disputes || []).find((d) => OPEN_STATES.includes(d.status));
  const latest = (disputes || [])[0];
  const escrowHeld = ['held', 'disbursed_partial'].includes(
    String(job?.escrow_status || job?.escrowStatus || '').toLowerCase(),
  );

  const uploadAll = async (list) => {
    const paths = [];
    for (const file of list.slice(0, 5)) paths.push(await ApiService.uploadEvidence(jobId, file));
    return paths;
  };

  const submitOpen = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const evidencePaths = await uploadAll(files);
      await ApiService.openDispute(jobId, { reasonCategory: category, description, evidencePaths });
      showToast('Dispute opened. Funds are frozen until Artiva reviews it.', 'success');
      setShowForm(false); setDescription(''); setFiles([]);
      await load();
    } catch (error) {
      showToast(error.message || 'Dispute could not be opened.', 'error');
    } finally { setBusy(false); }
  };

  const submitReply = async (e) => {
    e.preventDefault();
    if (!open) return;
    setBusy(true);
    try {
      const evidencePaths = await uploadAll(replyFiles);
      await ApiService.respondToDispute(open.id, { message: reply, evidencePaths });
      showToast('Response recorded.', 'success');
      setReply(''); setReplyFiles([]);
      await load();
    } catch (error) {
      showToast(error.message || 'Response could not be sent.', 'error');
    } finally { setBusy(false); }
  };

  const withdraw = async () => {
    if (!open) return;
    setBusy(true);
    try {
      await ApiService.withdrawDispute(open.id);
      showToast('Dispute withdrawn. Funds unfrozen.', 'success');
      await load();
    } catch (error) {
      showToast(error.message || 'Dispute could not be withdrawn.', 'error');
    } finally { setBusy(false); }
  };

  const filePicker = (list, setList, label) => (
    <label className="flex items-center gap-2 text-xs font-bold text-[#147A84] cursor-pointer">
      <ImagePlus className="w-4 h-4" />
      {label}{list.length ? ` (${list.length} selected)` : ''}
      <input
        type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden"
        onChange={(e) => setList([...e.target.files].slice(0, 5))}
      />
    </label>
  );

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Scale className="w-4 h-4 text-[#147A84]" />
        <h3 className="font-bold text-sm text-[#0E3B40]">Dispute resolution</h3>
      </div>

      {loadError && (
        <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">
          Couldn&apos;t load dispute status: {loadError}
        </p>
      )}
      {disputes === null && !loadError && <p className="text-xs text-slate-500">Loading dispute status…</p>}

      {open && (
        <div className="space-y-3">
          <p className="flex items-center gap-1.5 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            <Lock className="w-3.5 h-3.5" />
            {STATUS_LABELS[open.status]} — no payout, refund or supplier payment can move until Artiva decides.
          </p>
          <p className="text-xs text-slate-600">
            <strong className="capitalize">{open.reason_category.replaceAll('_', ' ')}</strong>
            {' '}opened by the {open.opened_by_role}: {open.description}
          </p>
          {open.money && (
            <p className="text-[11px] text-slate-500">
              Held {naira(open.money.totalPaid)} · supplier disbursed {naira(open.money.proformaDisbursed)}
              {' '}· distributable {naira(open.money.distributable)}
            </p>
          )}
          {open.evidence?.length > 0 && (
            <div className="flex gap-2 flex-wrap">
              {open.evidence.map((e) => (
                <a key={e.index} href={e.url} target="_blank" rel="noopener noreferrer">
                  <img loading="lazy" decoding="async" src={e.url} alt={`Evidence ${e.index + 1}`} className="w-16 h-16 object-cover rounded-xl border border-slate-200" />
                </a>
              ))}
            </div>
          )}
          {(open.responses || []).map((r, i) => (
            <div key={i} className="bg-slate-50 border border-slate-100 rounded-xl p-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {r.role} · {r.at ? new Date(r.at).toLocaleString() : ''}
              </p>
              <p className="text-xs text-slate-700 mt-0.5">{r.message}</p>
            </div>
          ))}
          {open.status !== 'pending_execution' && (
            <form onSubmit={submitReply} className="space-y-2">
              <textarea
                value={reply} onChange={(e) => setReply(e.target.value)} required rows={2}
                placeholder="Your side of the story…"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm focus:border-[#147A84] focus:outline-hidden"
              />
              <div className="flex items-center justify-between gap-2">
                {filePicker(replyFiles, setReplyFiles, 'Add evidence photos')}
                <button type="submit" disabled={busy || !reply.trim()}
                  className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-xl disabled:opacity-50">
                  {busy ? 'Sending…' : 'Send response'}
                </button>
              </div>
            </form>
          )}
          {open.opened_by === currentUser?.uid && open.status !== 'pending_execution' && (
            <button type="button" onClick={withdraw} disabled={busy}
              className="text-xs font-bold text-slate-500 underline disabled:opacity-50">
              Withdraw dispute (unfreezes funds)
            </button>
          )}
        </div>
      )}

      {!open && latest && (
        <p className="text-xs text-slate-600">
          Last dispute: <strong>{STATUS_LABELS[latest.status] || latest.status}</strong>
          {latest.decision?.reason ? ` — ${latest.decision.reason}` : ''}
        </p>
      )}

      {!open && escrowHeld && !showForm && (
        <button type="button" onClick={() => setShowForm(true)}
          className="flex items-center gap-1.5 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          <AlertTriangle className="w-3.5 h-3.5" /> Raise a dispute
        </button>
      )}
      {!open && !escrowHeld && disputes !== null && (
        <p className="text-[11px] text-slate-500">Disputes can be raised while payment is held in escrow.</p>
      )}

      {showForm && !open && (
        <form onSubmit={submitOpen} className="space-y-2">
          <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            Opening a dispute freezes the escrow funds — no payout, refund or supplier
            payment until Artiva reviews both sides and decides.
          </p>
          <select value={category} onChange={(e) => setCategory(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm focus:border-[#147A84] focus:outline-hidden">
            {DISPUTE_CATEGORIES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <textarea
            value={description} onChange={(e) => setDescription(e.target.value)} required rows={3}
            placeholder="What happened? Be specific — dates, what was agreed, what went wrong."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-sm focus:border-[#147A84] focus:outline-hidden"
          />
          <div className="flex items-center justify-between gap-2">
            {filePicker(files, setFiles, 'Add evidence photos')}
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowForm(false)}
                className="px-3 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl">Cancel</button>
              <button type="submit" disabled={busy || description.trim().length < 10}
                className="px-4 py-2 bg-amber-600 text-white text-xs font-bold rounded-xl disabled:opacity-50">
                {busy ? 'Opening…' : 'Open dispute'}
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
