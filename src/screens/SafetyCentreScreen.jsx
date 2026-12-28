import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban, Flag, PhoneCall, Plus, ShieldCheck, Siren, Trash2, UserRound,
} from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Safety Centre: emergency contacts (max 3), blocked users, own reports
 * and SOS incidents. Honest scope: Artiva alerts its admin team and your
 * emergency contacts; it is not connected to police/emergency services.
 */

const inputClass = 'w-full p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
const labelClass = 'block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1';

export function SafetyCentreScreen() {
  const { currentUser, navigateTo, showToast, t } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', relationship: '' });
  const [editingId, setEditingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setData(await ApiService.getSafetyCentre());
    } catch (err) {
      setLoadError(err?.message || 'Safety Centre could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (key, fn, successMessage) => {
    setBusy(key);
    try {
      const result = await fn();
      if (successMessage) showToast(successMessage, 'success');
      await load();
      return result;
    } catch (err) {
      showToast(err?.message || 'Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      setBusy('');
    }
  };

  const saveContact = async () => {
    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      relationship: form.relationship.trim(),
    };
    const result = editingId
      ? await run('contact', () => ApiService.updateEmergencyContact(editingId, payload), 'Emergency contact updated.')
      : await run('contact', () => ApiService.addEmergencyContact(payload), 'Emergency contact saved.');
    if (result) {
      setForm({ name: '', phone: '', relationship: '' });
      setEditingId(null);
    }
  };

  const contacts = data?.emergency_contacts || [];
  const blocks = data?.blocked_users || [];
  const reports = data?.reports || [];
  const incidents = data?.incidents || [];
  const backTo = currentUser?.role === 'artisan' ? 'artisan_dash' : 'client_dash';

  return (
    <div className="min-h-screen bg-[#F4F8F8]">
      <Header title={t('safety.title')} backTo={backTo} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4 pb-10">
        <p className="text-[11px] leading-relaxed bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl px-3.5 py-3">
          <strong>How Artiva safety works:</strong> SOS on a job alerts the Artiva
          admin team and your emergency contacts below (WhatsApp). Artiva is
          <strong> not connected to police or emergency services</strong> and cannot
          send help itself, in immediate danger call{' '}
          <a href="tel:112" className="font-extrabold underline">112</a> (Nigeria emergency number).
        </p>

        {loading && !data ? (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError && !data ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-center">
            <p className="text-xs font-semibold text-red-800">{loadError}</p>
            <button type="button" onClick={load} className="mt-2 text-xs font-bold text-red-800 underline">{t('common.retry')}</button>
          </div>
        ) : (
          <>
            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
              <h2 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
                <PhoneCall className="w-4 h-4 text-[#147A84]" />
                {t('safety.emergencyContacts')} ({contacts.length}/3)
              </h2>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                People Artiva messages on WhatsApp if you press SOS during a job.
                Only add people who agreed to this. They can reply STOP to opt out.
                Contacts are private, never shown to clients or artisans.
              </p>
              {contacts.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-2">
                  No emergency contacts yet. Add at least one before your next job.
                </p>
              )}
              {contacts.map((contact) => (
                <div key={contact.id} className="flex items-center justify-between gap-2 border border-slate-100 rounded-xl px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0E3B40] truncate">
                      {contact.name}
                      {contact.relationship ? <span className="text-slate-500 font-semibold"> · {contact.relationship}</span> : null}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {contact.phone}
                      {contact.whatsapp_opt_out ? ' · WhatsApp opted out (STOP)' : ''}
                    </p>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(contact.id);
                        setForm({
                          name: contact.name,
                          phone: contact.phone || '',
                          relationship: contact.relationship || '',
                        });
                      }}
                      className="px-2.5 py-1.5 bg-slate-100 text-slate-700 text-[11px] font-bold rounded-lg btn-press"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy === `del-${contact.id}`}
                      onClick={() => run(
                        `del-${contact.id}`,
                        () => ApiService.deleteEmergencyContact(contact.id),
                        'Emergency contact removed.',
                      )}
                      className="p-1.5 bg-red-50 text-red-700 rounded-lg btn-press disabled:opacity-50"
                      aria-label={`Remove ${contact.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              {(contacts.length < 3 || editingId) && (
                <div className="space-y-2 pt-1">
                  <div>
                    <label className={labelClass} htmlFor="ec-name">{t('safety.name')}</label>
                    <input
                      id="ec-name"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="e.g. Adaeze (sister)"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="ec-phone">WhatsApp phone (Nigerian)</label>
                    <input
                      id="ec-phone"
                      inputMode="tel"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder={t('auth.phonePlaceholder')}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="ec-rel">Relationship (optional)</label>
                    <input
                      id="ec-rel"
                      value={form.relationship}
                      onChange={(e) => setForm({ ...form, relationship: e.target.value })}
                      placeholder="Sister, spouse, friend…"
                      className={inputClass}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy === 'contact' || !form.name.trim() || !form.phone.trim()}
                      onClick={saveContact}
                      className="flex-1 py-3 bg-[#147A84] text-white text-xs font-extrabold rounded-xl disabled:opacity-50 btn-press flex items-center justify-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />
                      {editingId ? 'Save changes' : 'Add emergency contact'}
                    </button>
                    {editingId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setForm({ name: '', phone: '', relationship: '' });
                        }}
                        className="px-4 py-3 bg-white border border-slate-200 text-xs font-bold rounded-xl btn-press"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
              <h2 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
                <Ban className="w-4 h-4 text-[#147A84]" /> {t('safety.blockedUsers')} ({blocks.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Blocked pairs are never matched again, no matching, quotes,
                catalogue invites, direct hire, or new chats. Existing active
                jobs are unaffected.
              </p>
              {blocks.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-2">You have not blocked anyone.</p>
              )}
              {blocks.map((block) => (
                <div key={block.blocked_id} className="flex items-center justify-between gap-2 border border-slate-100 rounded-xl px-3 py-2.5">
                  <p className="text-sm font-bold text-[#0E3B40] flex items-center gap-1.5 min-w-0">
                    <UserRound className="w-4 h-4 text-slate-500 shrink-0" />
                    <span className="truncate">
                      {block.name}
                      {block.trade ? <span className="text-slate-500 font-semibold"> · {block.trade}</span> : null}
                    </span>
                  </p>
                  <button
                    type="button"
                    disabled={busy === `unblock-${block.blocked_id}`}
                    onClick={() => run(
                      `unblock-${block.blocked_id}`,
                      () => ApiService.unblockUser(block.blocked_id),
                      'User unblocked.',
                    )}
                    className="px-2.5 py-1.5 bg-slate-100 text-slate-700 text-[11px] font-bold rounded-lg btn-press disabled:opacity-50 shrink-0"
                  >
                    Unblock
                  </button>
                </div>
              ))}
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
              <h2 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
                <Flag className="w-4 h-4 text-[#147A84]" /> {t('safety.reports')} ({reports.length})
              </h2>
              {reports.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-2">
                  No reports. Use “Report user” on a job chat if something goes wrong.
                </p>
              )}
              {reports.map((report) => (
                <div key={report.id} className="flex items-center justify-between border border-slate-100 rounded-xl px-3 py-2.5">
                  <span className="text-xs font-bold text-[#0E3B40] capitalize">{report.category}</span>
                  <span className="text-[11px] font-semibold text-slate-500 capitalize">
                    {report.status.replaceAll('_', ' ')}
                  </span>
                </div>
              ))}
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-3">
              <h2 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
                <Siren className="w-4 h-4 text-red-600" /> My SOS incidents ({incidents.length})
              </h2>
              {incidents.length === 0 && (
                <p className="text-xs text-slate-500 text-center py-2">No SOS incidents. Stay safe.</p>
              )}
              {incidents.map((incident) => (
                <div key={incident.id} className="flex items-center justify-between border border-slate-100 rounded-xl px-3 py-2.5">
                  <span className="text-xs font-semibold text-slate-600">
                    {incident.created_at ? new Date(incident.created_at).toLocaleString('en-NG') : ''}
                  </span>
                  <span className="text-[11px] font-bold text-slate-500 capitalize">
                    {incident.status.replaceAll('_', ' ')}
                  </span>
                </div>
              ))}
            </section>

            <button
              type="button"
              onClick={() => navigateTo('safety')}
              className="w-full py-3 border border-[#147A84] text-[#147A84] font-bold text-xs rounded-xl btn-press flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4" /> Read how Artiva safety works
            </button>
          </>
        )}
      </main>
    </div>
  );
}
