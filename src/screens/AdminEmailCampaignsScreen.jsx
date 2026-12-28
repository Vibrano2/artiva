import React, { useCallback, useEffect, useState } from 'react';
import { Mail, Send, Eye, FlaskConical, ListPlus, Play } from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal';
const labelClass = 'block text-xs font-bold text-slate-600';
const SEGMENTS = [
  ['clients', 'Clients who opted in'],
  ['artisans', 'Artisans who opted in'],
  ['all', 'Everyone who opted in'],
];

/**
 * Email campaigns (finance/support admins; docs/EMAIL_CAMPAIGNS.md).
 * Only users who explicitly opted in to marketing email and are not
 * suppressed ever receive a campaign, the server enforces that at queue
 * and send time. Test-send goes to your own inbox only.
 */
export function AdminEmailCampaignsScreen() {
  const { showToast } = useApp();
  const [campaigns, setCampaigns] = useState([]);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [ratePerMinute, setRatePerMinute] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ subject: '', bodyText: '', segment: 'clients' });
  const [editingId, setEditingId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [audience, setAudience] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ApiService.listEmailCampaigns();
      setCampaigns(data.campaigns || []);
      setSmtpConfigured(data.smtpConfigured === true);
      setRatePerMinute(data.ratePerMinute);
    } catch (err) {
      setError(err?.message || 'Campaigns could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let cancelled = false;
    ApiService.emailCampaignAudience(form.segment)
      .then((data) => { if (!cancelled) setAudience(data); })
      .catch(() => { if (!cancelled) setAudience(null); });
    return () => { cancelled = true; };
  }, [form.segment]);

  const setField = (field) => (event) => {
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
  };

  const run = async (action, successMessage) => {
    setBusy(true);
    try {
      const result = await action();
      if (successMessage) showToast(successMessage(result), 'success');
      await load();
      return result;
    } catch (err) {
      showToast(err?.message || 'That did not work. Please try again.', 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = () => run(async () => {
    if (editingId) {
      const updated = await ApiService.updateEmailCampaign(editingId, form);
      setEditingId(null);
      return updated;
    }
    return ApiService.createEmailCampaign(form);
  }, () => 'Draft saved.').then((saved) => {
    if (saved) setForm({ subject: '', bodyText: '', segment: form.segment });
  });

  const editDraft = (campaign) => {
    setEditingId(campaign.id);
    setForm({ subject: campaign.subject, bodyText: campaign.bodyText, segment: campaign.segment });
    setPreview(null);
  };

  const showPreview = async (campaign) => {
    setBusy(true);
    try {
      setPreview(await ApiService.previewEmailCampaign(campaign.id));
    } catch (err) {
      showToast(err?.message || 'Preview could not be loaded.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const queue = (campaign) => {
    const ok = window.confirm(
      `Queue "${campaign.subject}" to ${SEGMENTS.find(([v]) => v === campaign.segment)?.[1]}? `
      + 'Only opted-in, non-suppressed addresses are emailed, paced by the server rate limit.',
    );
    if (!ok) return;
    run(
      () => ApiService.queueEmailCampaign(campaign.id),
      (r) => `Queued to ${r.recipients} recipient${r.recipients === 1 ? '' : 's'}. Sending runs automatically.`,
    );
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Email campaigns" backTo="admin_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5">
        <div className="bg-white p-5 rounded-2xl border border-slate-200">
          <div className="flex items-center gap-3">
            <Mail className="w-6 h-6 text-[#147A84]" />
            <div>
              <h1 className="font-bold text-[#0E3B40]">Marketing email</h1>
              <p className="text-xs text-slate-600">
                {smtpConfigured
                  ? `SMTP configured · sends paced at ${ratePerMinute}/minute · opted-in addresses only`
                  : 'SMTP is not configured on the server yet, drafts and previews work, sending is disabled.'}
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 p-4 rounded-2xl text-sm">
            {error}
            <button type="button" onClick={load} className="min-h-[44px] ml-2 font-bold underline">Retry</button>
          </div>
        )}

        <section className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
          <h2 className="font-bold text-[#0E3B40]">{editingId ? 'Edit draft' : 'New campaign'}</h2>
          <label className={labelClass}>
            Subject
            <input className={inputClass} value={form.subject} onChange={setField('subject')} maxLength={150} placeholder="e.g. New verified plumbers in Life Camp" />
          </label>
          <label className={labelClass}>
            Body (plain text, blank line = new paragraph)
            <textarea className={inputClass} value={form.bodyText} onChange={setField('bodyText')} rows={7} maxLength={10000} placeholder="Write the email. An unsubscribe footer is added automatically." />
          </label>
          <label className={labelClass}>
            Audience
            <select className={inputClass} value={form.segment} onChange={setField('segment')}>
              {SEGMENTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <p className="text-xs text-slate-600">
            {audience
              ? `${audience.eligible} eligible recipient${audience.eligible === 1 ? '' : 's'} right now (opted in, not suppressed).`
              : 'Counting eligible recipients…'}
          </p>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={saveDraft} className="min-h-[44px] flex-1 bg-[#147A84] text-white font-bold py-3 rounded-xl btn-press disabled:opacity-50">
              {editingId ? 'Save changes' : 'Save draft'}
            </button>
            {editingId && (
              <button type="button" disabled={busy} onClick={() => { setEditingId(null); setForm({ subject: '', bodyText: '', segment: 'clients' }); }} className="px-4 bg-slate-100 font-bold rounded-xl btn-press">
                Cancel
              </button>
            )}
          </div>
        </section>

        {preview && (
          <section className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
            <h2 className="font-bold text-[#0E3B40]">Preview</h2>
            <p className="text-xs text-slate-600">
              Subject: <strong>{preview.subject}</strong> · {preview.audience?.eligible ?? 0} eligible recipients
            </p>
            <pre className="whitespace-pre-wrap text-sm text-slate-700 bg-slate-50 rounded-xl p-3">{preview.text}</pre>
          </section>
        )}

        <section className="space-y-3">
          <h2 className="font-bold text-[#0E3B40]">Campaigns</h2>
          {loading ? <SkeletonLoader /> : campaigns.length === 0 ? (
            <p className="text-sm text-slate-600 bg-white p-5 rounded-2xl border border-slate-200">
              No campaigns yet. Save a draft above to get started.
            </p>
          ) : campaigns.map((campaign) => (
            <article key={campaign.id} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-bold text-[#0E3B40] truncate">{campaign.subject}</h3>
                  <p className="text-xs text-slate-600">
                    {SEGMENTS.find(([v]) => v === campaign.segment)?.[1]} · {campaign.status}
                    {campaign.status !== 'draft' && ` · sent ${campaign.counts.sent}, failed ${campaign.counts.failed}, skipped ${campaign.counts.skipped}, queued ${campaign.counts.queued}`}
                  </p>
                </div>
                <span className="text-xs font-bold uppercase tracking-wide bg-[#E8F5F6] text-[#147A84] px-2 py-1 rounded-full flex-shrink-0">
                  {campaign.status}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => showPreview(campaign)} className="inline-flex items-center gap-1 text-xs font-bold bg-slate-100 px-3 py-2 rounded-lg btn-press disabled:opacity-50">
                  <Eye className="w-3.5 h-3.5" /> Preview
                </button>
                {campaign.status === 'draft' && (
                  <>
                    <button type="button" disabled={busy} onClick={() => editDraft(campaign)} className="text-xs font-bold bg-slate-100 px-3 py-2 rounded-lg btn-press disabled:opacity-50">
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy || !smtpConfigured}
                      onClick={() => run(() => ApiService.testSendEmailCampaign(campaign.id), (r) => `Test sent to ${r.sentTo}.`)}
                      className="inline-flex items-center gap-1 text-xs font-bold bg-slate-100 px-3 py-2 rounded-lg btn-press disabled:opacity-50"
                    >
                      <FlaskConical className="w-3.5 h-3.5" /> Test to my inbox
                    </button>
                    <button
                      type="button"
                      disabled={busy || !smtpConfigured}
                      onClick={() => queue(campaign)}
                      className="inline-flex items-center gap-1 text-xs font-bold bg-[#147A84] text-white px-3 py-2 rounded-lg btn-press disabled:opacity-50"
                    >
                      <ListPlus className="w-3.5 h-3.5" /> Queue send
                    </button>
                  </>
                )}
                {(campaign.status === 'queued' || campaign.status === 'sending') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(
                      () => ApiService.processEmailCampaign(campaign.id),
                      (r) => `Batch processed: ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped.`,
                    )}
                    className="inline-flex items-center gap-1 text-xs font-bold bg-[#147A84] text-white px-3 py-2 rounded-lg btn-press disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" /> Process batch now
                  </button>
                )}
              </div>
              {campaign.status === 'completed' && (
                <p className="text-xs text-slate-600 inline-flex items-center gap-1">
                  <Send className="w-3.5 h-3.5" /> Finished. Counts above are the server record.
                </p>
              )}
            </article>
          ))}
        </section>
      </main>
    </div>
  );
}
