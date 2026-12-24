import React, { useState } from 'react';
import { useApp } from '../context/AppContext';

export const TICKET_CATEGORIES = [
  ['account', 'Account'],
  ['payment_escrow', 'Payment / escrow'],
  ['job_dispute', 'Job / dispute'],
  ['safety', 'Safety'],
  ['verification', 'Verification'],
  ['payout', 'Payout'],
  ['technical', 'Technical problem'],
  ['other', 'Other'],
];

export const categoryLabel = (category) =>
  TICKET_CATEGORIES.find(([value]) => value === category)?.[1] || category;

export function statusLabel(t, status) {
  const map = {
    open: 'support.statusOpen',
    pending_user: 'support.statusPendingUser',
    pending_admin: 'support.statusPendingAdmin',
    resolved: 'support.statusResolved',
    closed: 'support.statusClosed',
  };
  return map[status] ? t(map[status]) : status;
}

export function StatusPill({ status }) {
  const { t } = useApp();
  const styles = {
    open: 'bg-amber-100 text-amber-800',
    pending_user: 'bg-sky-100 text-sky-800',
    pending_admin: 'bg-violet-100 text-violet-800',
    resolved: 'bg-emerald-100 text-emerald-800',
    closed: 'bg-slate-200 text-slate-600',
  };
  return (
    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${styles[status] || styles.open}`}>
      {statusLabel(t, status)}
    </span>
  );
}

function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-NG', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

/**
 * One ticket thread (requester view). Internal admin notes are never
 * sent to this component by the API. onReply/onClose/onReopen return
 * the updated {ticket, messages} or throw.
 */
export function SupportThread({ ticket, messages, onReply, onClose, onReopen }) {
  const { t, showToast } = useApp();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('');

  const run = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
      setDraft('');
    } catch (err) {
      showToast(err?.message || t('common.errorGeneric'), 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#16858F]">
              {ticket.reference} · {categoryLabel(ticket.category)}
            </p>
            <h2 className="font-bold text-[#0E3B40] text-base mt-1">{ticket.subject}</h2>
            <p className="text-xs text-slate-500 mt-1">{formatWhen(ticket.created_at)}</p>
          </div>
          <StatusPill status={ticket.status} />
        </div>
      </div>

      <div className="space-y-3">
        {messages.map((m) => {
          const mine = m.author_type !== 'admin';
          return (
            <div
              key={m.id}
              className={`rounded-2xl border p-4 max-w-[92%] ${
                mine
                  ? 'bg-white border-slate-200 ml-auto'
                  : 'bg-[#E8F5F6] border-[#16858F]/25 mr-auto'
              }`}
            >
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {mine ? t('support.you') : t('support.supportTeam')} · {formatWhen(m.created_at)}
              </p>
              <p className="text-sm text-[#0E3B40] whitespace-pre-wrap mt-1">{m.body}</p>
            </div>
          );
        })}
      </div>

      {ticket.status !== 'closed' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <label className="block text-xs font-bold text-[#0E3B40]" htmlFor="support-reply">
            {t('support.reply')}
          </label>
          <textarea
            id="support-reply"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            maxLength={5000}
            className="w-full p-3 border border-slate-200 rounded-xl text-sm focus:border-[#16858F] focus:outline-hidden"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== '' || draft.trim().length < 2}
              onClick={() => run('reply', () => onReply(draft.trim()))}
              className="px-4 py-2.5 bg-[#16858F] hover:bg-[#0E5C63] disabled:opacity-50 text-white text-xs font-bold rounded-xl btn-press"
            >
              {t('support.sendReply')}
            </button>
            <button
              type="button"
              disabled={busy !== ''}
              onClick={() => run('close', onClose)}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-[#0E3B40] text-xs font-bold rounded-xl btn-press"
            >
              {t('support.closeTicket')}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy !== ''}
          onClick={() => run('reopen', onReopen)}
          className="px-4 py-2.5 bg-[#16858F] hover:bg-[#0E5C63] disabled:opacity-50 text-white text-xs font-bold rounded-xl btn-press"
        >
          {t('support.reopenTicket')}
        </button>
      )}
    </div>
  );
}
