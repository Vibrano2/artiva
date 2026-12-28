import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { OfflineBanner } from '../components/OfflineBanner';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import {
  ApiService, formatNaira, formatScheduled, formatDurationMinutes,
  quoteTimeLeft, QUOTE_PRICE_MIN_RATIO, QUOTE_PRICE_MAX_RATIO,
} from '../services';
import {
  AlertTriangle, CalendarClock, CheckCircle2, Clock, EyeOff, FileText,
  MapPin, Pencil, RefreshCw, Send, Trash2, XCircle,
} from 'lucide-react';

function statusChip(invitation) {
  const mine = invitation.my_quote?.status;
  const round = invitation.quote_status;
  if (mine === 'accepted') return { label: 'Your quote was accepted', classes: 'bg-emerald-100 text-emerald-800' };
  if (mine === 'declined' || mine === 'rejected') return { label: 'Quote declined', classes: 'bg-slate-100 text-slate-500' };
  if (mine === 'withdrawn') return { label: 'Quote withdrawn', classes: 'bg-slate-100 text-slate-500' };
  if (mine === 'expired' || round === 'expired') return { label: 'Round expired', classes: 'bg-amber-100 text-amber-900' };
  if (round === 'closed') return { label: 'Round closed', classes: 'bg-slate-100 text-slate-500' };
  if (round === 'converted') return { label: 'Converted to matching', classes: 'bg-slate-100 text-slate-500' };
  if (round === 'accepted') return { label: 'Another quote was accepted', classes: 'bg-slate-100 text-slate-500' };
  if (invitation.my_quote) return { label: 'Quoted, awaiting client', classes: 'bg-[#E8F5F6] text-[#147A84]' };
  return { label: 'Invited, send your quote', classes: 'bg-amber-100 text-amber-900' };
}

function toLocalInputValue(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function emptyForm(quote) {
  return {
    price: quote?.price != null ? String(quote.price) : '',
    message: quote?.message || '',
    duration: quote?.estimated_duration_minutes ? String(quote.estimated_duration_minutes) : '',
    earliest: toLocalInputValue(quote?.earliest_availability),
  };
}

export function ArtisanQuoteInboxScreen() {
  const { navigateTo, showToast } = useApp();
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [openFormJobId, setOpenFormJobId] = useState(null);
  const [forms, setForms] = useState({});
  const [busyJobId, setBusyJobId] = useState(null);
  const [cardErrors, setCardErrors] = useState({});
  const [confirmWithdrawJobId, setConfirmWithdrawJobId] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) { setLoading(true); setLoadError(null); }
    try {
      setInvitations(await ApiService.getQuoteInbox());
    } catch (err) {
      if (!silent) setLoadError(err?.message || 'Your quote invitations could not be loaded.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, []);

  const setForm = (jobId, patch) => setForms((prev) => ({
    ...prev,
    [jobId]: { ...emptyForm(null), ...prev[jobId], ...patch },
  }));

  const toggleForm = (invitation) => {
    const jobId = invitation.job?.job_id;
    if (openFormJobId === jobId) { setOpenFormJobId(null); return; }
    setForms((prev) => ({ ...prev, [jobId]: prev[jobId] || emptyForm(invitation.my_quote) }));
    setCardErrors((prev) => ({ ...prev, [jobId]: null }));
    setOpenFormJobId(jobId);
  };

  const friendlyError = (err) => {
    if (err?.code === 'CONTACT_INFO_BLOCKED') {
      return 'Your message looks like it contains contact details (phone, WhatsApp or email). Remove them, clients contact you in-app after accepting a quote.';
    }
    if (err?.code === 'ARTISAN_UNAVAILABLE') {
      return err.message || 'You are marked unavailable for this job, so the quote was not sent.';
    }
    return err?.message || 'Something went wrong. Please try again.';
  };

  const handleSubmit = async (invitation) => {
    const job = invitation.job;
    const jobId = job?.job_id;
    const form = forms[jobId] || emptyForm(invitation.my_quote);
    const price = Number(form.price);
    const target = Number(job?.budget || 0);
    const fail = (message) => setCardErrors((prev) => ({ ...prev, [jobId]: message }));

    if (!Number.isFinite(price) || price <= 0) return fail('Enter your quote price (₦).');
    if (target > 0) {
      const min = Math.ceil(target * QUOTE_PRICE_MIN_RATIO);
      const max = Math.floor(target * QUOTE_PRICE_MAX_RATIO);
      if (price < min || price > max) {
        return fail(`Quotes for this job must be between ${formatNaira(min)} and ${formatNaira(max)} (10%–300% of the client's ${formatNaira(target)} target).`);
      }
    }

    const editing = Boolean(invitation.my_quote) && invitation.my_quote.status !== 'withdrawn';
    setBusyJobId(jobId);
    fail(null);
    try {
      const payload = {
        price,
        message: form.message,
        estimated_duration_minutes: form.duration ? Number(form.duration) : undefined,
        earliest_availability: form.earliest ? new Date(form.earliest).toISOString() : undefined,
      };
      if (editing) await ApiService.editMyQuote(jobId, payload);
      else await ApiService.submitQuote(jobId, payload);
      showToast(editing ? 'Quote updated.' : 'Quote sent to the client.', 'success');
      setOpenFormJobId(null);
      setForms((prev) => ({ ...prev, [jobId]: undefined }));
      await load(true);
    } catch (err) {
      fail(friendlyError(err));
    } finally {
      setBusyJobId(null);
    }
    return undefined;
  };

  const handleWithdraw = async (invitation) => {
    const jobId = invitation.job?.job_id;
    setBusyJobId(jobId);
    setCardErrors((prev) => ({ ...prev, [jobId]: null }));
    try {
      await ApiService.withdrawMyQuote(jobId);
      showToast('Quote withdrawn.', 'success');
      setConfirmWithdrawJobId(null);
      setOpenFormJobId(null);
      await load(true);
    } catch (err) {
      setCardErrors((prev) => ({ ...prev, [jobId]: friendlyError(err) }));
    } finally {
      setBusyJobId(null);
    }
  };

  const pendingCount = invitations.filter(
    (inv) => inv.quote_status === 'open' && !inv.my_quote
  ).length;

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Quote Invitations" backTo="artisan_dash" />
      <OfflineBanner onRetry={() => load()} />

      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1.5">
          <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#147A84]" />
            Jobs you&apos;re invited to quote on
            {pendingCount > 0 && (
              <span className="px-2 py-0.5 bg-amber-100 text-amber-900 text-[11px] font-extrabold rounded-full">
                {pendingCount} awaiting your quote
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-500 flex items-start gap-1.5 leading-relaxed">
            <EyeOff className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-[#147A84]" />
            Quotes are sealed: other artisans&apos; quotes are hidden, and yours stays hidden from them.
            The client compares quotes and picks one, you&apos;re paid through escrow if yours is accepted.
          </p>
        </div>

        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif]">
            Invitations ({invitations.length})
          </h3>
          <button
            onClick={() => load()}
            className="p-2 text-slate-500 hover:text-[#147A84] rounded-full hover:bg-slate-100"
            title="Refresh invitations"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {loading ? (
          <SkeletonLoader type="card" count={3} />
        ) : loadError ? (
          <div role="alert" className="bg-white p-8 rounded-3xl border border-red-200 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-red-500 mx-auto" />
            <h4 className="font-bold text-[#0E3B40]">Couldn&apos;t load invitations</h4>
            <p className="text-xs text-slate-500">{loadError}</p>
            <button onClick={() => load()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl">
              Try Again
            </button>
          </div>
        ) : invitations.length === 0 ? (
          <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-3">
            <FileText className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="font-bold text-[#0E3B40]">No quote invitations yet</h4>
            <p className="text-xs text-slate-500 leading-relaxed">
              When a client asks for quotes and you&apos;re invited, the job will appear here.
              Staying available and keeping a good rating improves your chances of being invited.
            </p>
            <button
              onClick={() => navigateTo('artisan_dash')}
              className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl"
            >
              Back to Dashboard
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {invitations.map((invitation) => {
              const job = invitation.job || {};
              const jobId = job.job_id;
              const chip = statusChip(invitation);
              const mine = invitation.my_quote;
              const roundOpen = invitation.quote_status === 'open';
              const canQuote = roundOpen && !['accepted', 'declined', 'rejected'].includes(mine?.status);
              const editing = Boolean(mine) && mine.status !== 'withdrawn';
              const form = forms[jobId] || emptyForm(mine);
              const target = Number(job.budget || 0);
              const minPrice = target > 0 ? Math.ceil(target * QUOTE_PRICE_MIN_RATIO) : null;
              const maxPrice = target > 0 ? Math.floor(target * QUOTE_PRICE_MAX_RATIO) : null;
              const busy = busyJobId === jobId;

              return (
                <article key={jobId || invitation.invitation_status} className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-bold text-[#0E3B40]">{job.trade || 'Trade'} job</h4>
                      <p className="text-xs text-slate-500 line-clamp-2">{job.description || 'Job request'}</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold uppercase flex-shrink-0 ${chip.classes}`}>
                      {chip.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600">
                    {job.location && (
                      <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-[#147A84]" />{job.location}</span>
                    )}
                    <span>Client target: <strong className="text-[#0E3B40]">{formatNaira(target)}</strong></span>
                    {job.scheduled_for
                      ? <span className="flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5 text-[#147A84]" />{formatScheduled(job.scheduled_for)}</span>
                      : job.urgency && <span>{job.urgency}</span>}
                    {invitation.quote_deadline && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#147A84]" />
                        {roundOpen ? `Quotes close: ${quoteTimeLeft(invitation.quote_deadline, now).toLowerCase()}` : `Deadline was ${formatScheduled(invitation.quote_deadline)}`}
                      </span>
                    )}
                  </div>

                  {mine && mine.status !== 'withdrawn' && (
                    <div className="bg-[#F4F8F8] rounded-xl px-3 py-2.5 space-y-1">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Your quote</p>
                      <p className="text-lg font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">{formatNaira(mine.price)}</p>
                      {mine.message && <p className="text-xs text-slate-600">“{mine.message}”</p>}
                      <div className="flex flex-wrap gap-x-4 text-[11px] font-semibold text-slate-600">
                        {mine.estimated_duration_minutes && (
                          <span>About {formatDurationMinutes(mine.estimated_duration_minutes)}</span>
                        )}
                        {mine.earliest_availability && (
                          <span>Earliest: {formatScheduled(mine.earliest_availability)}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {mine?.status === 'accepted' && (
                    <p className="text-xs font-semibold text-emerald-800 flex items-start gap-1.5">
                      <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                      The client accepted your quote. Watch your dashboard and job chat for payment and next steps.
                    </p>
                  )}
                  {['declined', 'rejected'].includes(mine?.status) && (
                    <p className="text-xs font-semibold text-slate-500 flex items-start gap-1.5">
                      <XCircle className="w-4 h-4 flex-shrink-0" />
                      The client picked another quote this time. New invitations will appear here.
                    </p>
                  )}

                  {cardErrors[jobId] && (
                    <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-semibold rounded-xl">
                      {cardErrors[jobId]}
                    </div>
                  )}

                  {canQuote && openFormJobId !== jobId && (
                    <div className="flex gap-2">
                      <button
                        onClick={() => toggleForm(invitation)}
                        className="flex-1 py-3 bg-[#147A84] hover:bg-[#0E5C63] text-white text-sm font-extrabold rounded-2xl flex items-center justify-center gap-2 btn-press"
                      >
                        {editing ? <><Pencil className="w-4 h-4" /> Edit my quote</> : <><Send className="w-4 h-4" /> Send a quote</>}
                      </button>
                      {editing && confirmWithdrawJobId !== jobId && (
                        <button
                          onClick={() => setConfirmWithdrawJobId(jobId)}
                          className="px-3 py-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-2xl flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Withdraw
                        </button>
                      )}
                    </div>
                  )}

                  {confirmWithdrawJobId === jobId && (
                    <div className="border border-red-200 bg-red-50 rounded-xl p-3 space-y-2">
                      <p className="text-xs font-semibold text-red-800">
                        Withdraw your quote? The client will no longer be able to accept it.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() => setConfirmWithdrawJobId(null)}
                          disabled={busy}
                          className="py-2.5 bg-white border border-slate-200 text-slate-700 text-xs font-bold rounded-xl disabled:opacity-50"
                        >
                          Keep my quote
                        </button>
                        <button
                          onClick={() => handleWithdraw(invitation)}
                          disabled={busy}
                          className="py-2.5 bg-red-600 text-white text-xs font-extrabold rounded-xl disabled:opacity-50"
                        >
                          {busy ? 'Withdrawing…' : 'Withdraw quote'}
                        </button>
                      </div>
                    </div>
                  )}

                  {canQuote && openFormJobId === jobId && (
                    <form
                      className="space-y-3 border-t border-slate-100 pt-3"
                      onSubmit={(e) => { e.preventDefault(); handleSubmit(invitation); }}
                    >
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                          Your price (₦)
                        </label>
                        <div className="relative">
                          <span className="absolute left-3.5 top-3 text-sm font-bold text-slate-500">₦</span>
                          <input
                            type="number"
                            min="1"
                            value={form.price}
                            onChange={(e) => setForm(jobId, { price: e.target.value })}
                            placeholder={target ? `e.g. ${target}` : 'e.g. 15000'}
                            className="w-full p-3 pl-8 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
                            required
                          />
                        </div>
                        {minPrice != null && (
                          <p className="text-[11px] text-slate-500 mt-1">
                            Must be between {formatNaira(minPrice)} and {formatNaira(maxPrice)}, 10%–300% of the client&apos;s {formatNaira(target)} target.
                            If accepted, this exact price is paid into escrow for you.
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">
                          Message to the client
                        </label>
                        <textarea
                          value={form.message}
                          onChange={(e) => setForm(jobId, { message: e.target.value })}
                          placeholder="e.g. I can fix this today, price includes parts and a 30-day workmanship guarantee."
                          rows={3}
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
                        />
                        <p className="text-[11px] text-amber-700 mt-1">
                          Don&apos;t include phone numbers, WhatsApp or email, messages with contact details are blocked.
                          You&apos;ll chat in-app once your quote is accepted.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <label className="block space-y-1.5">
                          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Estimated duration</span>
                          <select
                            value={form.duration}
                            onChange={(e) => setForm(jobId, { duration: e.target.value })}
                            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
                          >
                            <option value="">Not sure</option>
                            {[30, 60, 90, 120, 180, 240, 360, 480].map((m) => (
                              <option key={m} value={m}>{formatDurationMinutes(m)}</option>
                            ))}
                          </select>
                        </label>
                        <label className="block space-y-1.5">
                          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Earliest you can start</span>
                          <input
                            type="datetime-local"
                            value={form.earliest}
                            onChange={(e) => setForm(jobId, { earliest: e.target.value })}
                            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setOpenFormJobId(null)}
                          disabled={busy}
                          className="py-3 bg-slate-100 text-slate-700 text-sm font-bold rounded-2xl disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={busy}
                          className="py-3 bg-[#147A84] hover:bg-[#0E5C63] text-white text-sm font-extrabold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {busy
                            ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            : <Send className="w-4 h-4" />}
                          {editing ? 'Update quote' : 'Send quote'}
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
