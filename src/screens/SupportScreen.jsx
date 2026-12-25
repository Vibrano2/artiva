import React, { useCallback, useEffect, useState } from 'react';
import { Footer } from '../components/Footer';
import { Navbar } from '../components/Navbar';
import { SupportThread, StatusPill, TICKET_CATEGORIES, categoryLabel } from '../components/SupportThread';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { CheckCircle2, Copy, LifeBuoy } from 'lucide-react';
import { Turnstile } from '../components/Turnstile';

const inputClass = 'w-full p-3 border border-slate-200 rounded-xl text-sm text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
const labelClass = 'block text-xs font-bold text-[#0E3B40] mb-1';

/**
 * Contact support + my tickets. Guests leave an email/phone and get a
 * private signed ticket link; signed-in users see their own tickets and
 * can link a ticket to a job they are part of (job id optional).
 * With a `token` prop this is the guest ticket-link thread view.
 */
export function SupportScreen({ token = null }) {
  const { currentUser, navigateTo, t, showToast } = useApp();
  const [form, setForm] = useState({
    category: 'other', subject: '', message: '', name: '', email: '', phone: '', job_id: '', website: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState(null);
  const [myTickets, setMyTickets] = useState(null);
  const [open, setOpen] = useState(null); // {ticket, messages}
  const [guestError, setGuestError] = useState(null);

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const loadMine = useCallback(async () => {
    if (!currentUser) return;
    try {
      setMyTickets(await ApiService.getMySupportTickets());
    } catch {
      setMyTickets([]);
    }
  }, [currentUser]);

  useEffect(() => { void loadMine(); }, [loadMine]);

  useEffect(() => {
    if (!token) return;
    ApiService.getGuestTicket(token)
      .then((data) => setOpen(data))
      .catch((err) => setGuestError(err?.message || t('common.errorGeneric')));
  }, [token, t]);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        category: form.category,
        subject: form.subject.trim(),
        message: form.message.trim(),
        website: form.website, // honeypot: humans never fill this
        ...(currentUser
          ? (form.job_id.trim() ? { job_id: form.job_id.trim() } : {})
          : {
            name: form.name.trim() || undefined,
            email: form.email.trim() || undefined,
            phone: form.phone.trim() || undefined,
          }),
      };
      const result = await ApiService.createSupportTicket(payload);
      setCreated(result);
      setOpen({ ticket: result.ticket, messages: result.messages || [] });
      showToast(t('support.ticketCreated', { reference: result.ticket.reference }), 'success');
      void loadMine();
    } catch (err) {
      showToast(err?.message || t('common.errorGeneric'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const guestLink = created?.guest_token
    ? `${window.location.origin}/support/ticket/${created.guest_token}`
    : null;

  const copyGuestLink = async () => {
    try {
      await navigator.clipboard.writeText(guestLink);
      showToast(t('support.copyLink'), 'success');
    } catch {
      showToast(guestLink, 'info');
    }
  };

  const openMine = async (id) => {
    try {
      setOpen(await ApiService.getSupportTicket(id));
      setCreated(null);
    } catch (err) {
      showToast(err?.message || t('common.errorGeneric'), 'error');
    }
  };

  const threadActions = token
    ? {
      onReply: async (message) => setOpen(await ApiService.replyGuestTicket(token, message)),
      onClose: async () => setOpen(await ApiService.closeGuestTicket(token)),
      onReopen: async () => setOpen(await ApiService.reopenGuestTicket(token)),
    }
    : open
      ? {
        onReply: async (message) => { setOpen(await ApiService.replySupportTicket(open.ticket.id, message)); void loadMine(); },
        onClose: async () => { setOpen(await ApiService.closeSupportTicket(open.ticket.id)); void loadMine(); },
        onReopen: async () => { setOpen(await ApiService.reopenSupportTicket(open.ticket.id)); void loadMine(); },
      }
      : null;

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col justify-between">
      <Navbar />
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="flex items-start gap-3">
          <LifeBuoy className="w-7 h-7 text-[#147A84] flex-shrink-0" />
          <div>
            <h1 className="text-2xl font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">{t('support.contactSupport')}</h1>
            <p className="text-xs text-slate-500 mt-1">{t('support.emergencyNote')}</p>
          </div>
        </div>

        {guestError && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <p className="text-sm text-slate-600">{guestError}</p>
            <button
              type="button"
              onClick={() => navigateTo('support')}
              className="mt-3 min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press"
            >
              {t('support.newTicket')}
            </button>
          </div>
        )}

        {created && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 space-y-2">
            <p className="text-sm font-bold text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5" />
              {t('support.ticketCreated', { reference: created.ticket.reference })}
            </p>
            {guestLink && (
              <>
                <p className="text-xs text-emerald-900">{t('support.guestLinkNote')}</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input readOnly value={guestLink} className={`${inputClass} bg-white`} aria-label={t('support.copyLink')} />
                  <button
                    type="button"
                    onClick={copyGuestLink}
                    className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl flex items-center justify-center gap-1.5 btn-press"
                  >
                    <Copy className="w-4 h-4" /> {t('support.copyLink')}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {open && threadActions ? (
          <>
            <SupportThread ticket={open.ticket} messages={open.messages} {...threadActions} />
            {!token && (
              <button
                type="button"
                onClick={() => { setOpen(null); setCreated(null); }}
                className="text-xs font-bold text-[#147A84] btn-press"
              >
                ← {t('support.myTickets')}
              </button>
            )}
          </>
        ) : !token && !guestError ? (
          <>
            <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="font-bold text-[#0E3B40]">{t('support.newTicket')}</h2>
              <div>
                <label className={labelClass} htmlFor="support-category">{t('support.category')}</label>
                <select id="support-category" value={form.category} onChange={setField('category')} className={inputClass}>
                  {TICKET_CATEGORIES.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="support-subject">{t('support.subject')}</label>
                <input id="support-subject" value={form.subject} onChange={setField('subject')} maxLength={160} required className={inputClass} />
              </div>
              <div>
                <label className={labelClass} htmlFor="support-message">{t('support.message')}</label>
                <textarea id="support-message" value={form.message} onChange={setField('message')} rows={5} maxLength={5000} required className={inputClass} />
              </div>
              {currentUser ? (
                <div>
                  <label className={labelClass} htmlFor="support-job">
                    Job ID ({t('common.optional')})
                  </label>
                  <input id="support-job" value={form.job_id} onChange={setField('job_id')} maxLength={128} className={inputClass} />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Only a job you are part of can be linked. Leave blank if unsure and describe the job in your message.
                  </p>
                </div>
              ) : (
                <>
                  <div>
                    <label className={labelClass} htmlFor="support-name">{t('support.yourName')} ({t('common.optional')})</label>
                    <input id="support-name" value={form.name} onChange={setField('name')} maxLength={80} className={inputClass} />
                  </div>
                  <p className="text-xs font-bold text-[#0E3B40]">{t('support.emailOrPhone')}</p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input type="email" value={form.email} onChange={setField('email')} placeholder={t('auth.email')} aria-label={t('auth.email')} className={inputClass} />
                    <input type="tel" value={form.phone} onChange={setField('phone')} placeholder={t('auth.phonePlaceholder')} aria-label={t('auth.phone')} className={inputClass} />
                  </div>
                </>
              )}
              {/* Honeypot: hidden from humans, bots fill it and are rejected. */}
              <div aria-hidden="true" className="hidden">
                <label htmlFor="support-website">Website</label>
                <input
                  id="support-website"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={form.website}
                  onChange={setField('website')}
                />
              </div>
              <Turnstile action="support" />
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-[#147A84] hover:bg-[#0E5C63] disabled:opacity-50 text-white font-bold text-sm rounded-xl btn-press"
              >
                {submitting ? t('support.sending') : t('support.send')}
              </button>
            </form>

            {currentUser && (
              <section className="space-y-3">
                <h2 className="font-bold text-[#0E3B40]">{t('support.myTickets')}</h2>
                {myTickets === null ? (
                  <p className="text-sm text-slate-500">{t('common.loading')}</p>
                ) : myTickets.length === 0 ? (
                  <p className="text-sm text-slate-500">{t('support.noTickets')}</p>
                ) : myTickets.map((ticket) => (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => openMine(ticket.id)}
                    className="w-full bg-white rounded-2xl border border-slate-200 p-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50/60 btn-press"
                  >
                    <span>
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-[#147A84]">
                        {ticket.reference} · {categoryLabel(ticket.category)}
                      </span>
                      <span className="block font-bold text-[#0E3B40] text-sm mt-0.5">{ticket.subject}</span>
                    </span>
                    <StatusPill status={ticket.status} />
                  </button>
                ))}
              </section>
            )}
          </>
        ) : null}
      </main>
      <Footer />
    </div>
  );
}
