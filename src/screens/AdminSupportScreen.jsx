import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { StatusPill, TICKET_CATEGORIES, categoryLabel } from '../components/SupportThread';
import { helpCategoryLabel } from './HelpCenterPage';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { BookOpen, LifeBuoy, Lock, RefreshCw } from 'lucide-react';

const inputClass = 'w-full p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';
const labelClass = 'block text-xs font-bold text-[#0E3B40] mb-1';
const STATUSES = ['open', 'pending_user', 'pending_admin', 'resolved', 'closed'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const LANGS = [['en', 'English'], ['ha', 'Hausa'], ['yo', 'Yoruba'], ['ig', 'Igbo'], ['pcm', 'Pidgin']];

function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-NG', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

/**
 * Admin support queue (oldest first) + help-centre article manager.
 * Internal notes are admin-only and are never shown to the requester.
 */
export function AdminSupportScreen() {
  const { showToast, currentUser } = useApp();
  const [tab, setTab] = useState('queue');
  const [queue, setQueue] = useState(null);
  const [filters, setFilters] = useState({ status: '', priority: '', category: '', assigned: '' });
  const [detail, setDetail] = useState(null);
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [loadError, setLoadError] = useState(null);

  const [articles, setArticles] = useState(null);
  const [articlesError, setArticlesError] = useState('');
  const [editing, setEditing] = useState(null); // article being edited or 'new'
  const [articleForm, setArticleForm] = useState(null);
  const [articleLang, setArticleLang] = useState('en');

  const loadQueue = useCallback(async () => {
    try {
      setQueue(await ApiService.getAdminSupportQueue(filters));
      setLoadError(null);
    } catch (err) {
      setLoadError(err?.message || 'Support queue could not be loaded.');
    }
  }, [filters]);

  const loadArticles = useCallback(async () => {
    try {
      setArticles(await ApiService.getAdminHelpArticles());
      setArticlesError('');
    } catch (err) {
      setArticlesError(err?.message || 'Help articles could not be loaded.');
    }
  }, [showToast]);

  useEffect(() => { void loadQueue(); }, [loadQueue]);
  useEffect(() => { if (tab === 'articles' && articles === null) void loadArticles(); }, [tab, articles, loadArticles]);

  const run = async (key, fn, success) => {
    setBusy(key);
    try {
      const result = await fn();
      if (success) showToast(success, 'success');
      return result;
    } catch (err) {
      showToast(err?.message || 'Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      setBusy('');
    }
  };

  const openTicket = async (id) => {
    const data = await run(`open-${id}`, () => ApiService.getAdminSupportTicket(id));
    if (data) setDetail(data);
  };

  const refreshDetail = async (id) => {
    const data = await ApiService.getAdminSupportTicket(id).catch(() => null);
    if (data) setDetail(data);
    void loadQueue();
  };

  const startEdit = (article) => {
    setEditing(article ? article.slug : 'new');
    setArticleLang('en');
    setArticleForm(article ? {
      slug: article.slug,
      category: article.category,
      published: article.published,
      sort_order: article.sort_order ?? 0,
      translations: article.translations || { en: { title: article.title, body: article.body } },
    } : {
      slug: '', category: 'support', published: false, sort_order: 0,
      translations: { en: { title: '', body: '' } },
    });
  };

  const saveArticle = async () => {
    const payload = {
      category: articleForm.category.trim(),
      published: articleForm.published,
      sort_order: Number(articleForm.sort_order) || 0,
      translations: articleForm.translations,
    };
    const result = await run('save-article', () => (editing === 'new'
      ? ApiService.adminCreateHelpArticle({ slug: articleForm.slug.trim() || undefined, ...payload })
      : ApiService.adminUpdateHelpArticle(editing, payload)));
    if (result) {
      showToast(result.message || 'Article saved.', 'success');
      setEditing(null);
      setArticleForm(null);
      void loadArticles();
    }
  };

  const setTranslation = (field) => (e) => {
    const value = e.target.value;
    setArticleForm((f) => ({
      ...f,
      translations: {
        ...f.translations,
        [articleLang]: { title: '', body: '', ...(f.translations[articleLang] || {}), [field]: value },
      },
    }));
  };

  const tickets = queue?.tickets || [];
  const counts = queue?.counts || {};

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Support" backTo="admin_dash" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-5">
        <div className="bg-slate-900 text-white p-5 rounded-3xl flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <LifeBuoy className="w-7 h-7 text-[#16D4C6] shrink-0" />
            <div>
              <h1 className="text-lg font-bold font-['Outfit',sans-serif]">Support queue</h1>
              <p className="text-xs text-slate-300">
                {queue
                  ? `${counts.open || 0} open · ${counts.pending_admin || 0} waiting for support · ${counts.unassigned || 0} unassigned, oldest first`
                  : 'Tickets oldest first. Internal notes are never shown to requesters.'}
              </p>
            </div>
          </div>
          <button type="button" onClick={() => { void loadQueue(); if (tab === 'articles') void loadArticles(); }} className="p-2 rounded-full hover:bg-white/10 btn-press" aria-label="Refresh">
            <RefreshCw className="w-5 h-5" />
          </button>
        </div>

        <div className="flex gap-2">
          {[['queue', 'Tickets'], ['articles', 'Help articles']].map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`px-4 py-2 rounded-full text-xs font-bold btn-press ${tab === value ? 'bg-[#147A84] text-white' : 'bg-white border border-slate-200 text-[#0E3B40]'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'queue' && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <select aria-label="Status filter" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} className={inputClass}>
                <option value="">All statuses</option>
                {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}
              </select>
              <select aria-label="Priority filter" value={filters.priority} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))} className={inputClass}>
                <option value="">All priorities</option>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select aria-label="Category filter" value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))} className={inputClass}>
                <option value="">All categories</option>
                {TICKET_CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select aria-label="Assignment filter" value={filters.assigned} onChange={(e) => setFilters((f) => ({ ...f, assigned: e.target.value }))} className={inputClass}>
                <option value="">Anyone</option>
                <option value="unassigned">Unassigned</option>
              </select>
            </div>

            {loadError && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-2xl p-4">{loadError}</p>}

            {detail ? (
              <section className="space-y-4">
                <button type="button" onClick={() => setDetail(null)} className="text-xs font-bold text-[#147A84] btn-press">
                  ← Back to queue
                </button>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#147A84]">
                        {detail.ticket.reference} · {categoryLabel(detail.ticket.category)} · {detail.ticket.priority}
                      </p>
                      <h2 className="font-bold text-[#0E3B40] mt-1">{detail.ticket.subject}</h2>
                      <p className="text-xs text-slate-600 mt-1">
                        {detail.ticket.requester_uid
                          ? `User ${detail.ticket.requester_uid}`
                          : `Guest ${detail.ticket.guest?.name || ''} ${detail.ticket.guest?.email || ''} ${detail.ticket.guest?.phone ? `+${detail.ticket.guest.phone}` : ''}`}
                        {detail.ticket.job_id ? ` · Job ${detail.ticket.job_id}` : ''}
                        {detail.ticket.assigned_to ? ` · Assigned ${detail.ticket.assigned_to}` : ' · Unassigned'}
                      </p>
                    </div>
                    <StatusPill status={detail.ticket.status} />
                  </div>
                  <div className="grid grid-cols-2 min-[420px]:grid-cols-3 gap-2 mt-4">
                    <select
                      aria-label="Ticket status"
                      value={detail.ticket.status}
                      onChange={async (e) => {
                        await run('status', () => ApiService.adminUpdateSupportTicket(detail.ticket.id, { status: e.target.value }), 'Status updated.');
                        void refreshDetail(detail.ticket.id);
                      }}
                      className={inputClass}
                    >
                      {STATUSES.map((s) => <option key={s} value={s}>{s.replaceAll('_', ' ')}</option>)}
                    </select>
                    <select
                      aria-label="Ticket priority"
                      value={detail.ticket.priority}
                      onChange={async (e) => {
                        await run('priority', () => ApiService.adminUpdateSupportTicket(detail.ticket.id, { priority: e.target.value }), 'Priority updated.');
                        void refreshDetail(detail.ticket.id);
                      }}
                      className={inputClass}
                    >
                      {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <button
                      type="button"
                      disabled={busy !== ''}
                      onClick={async () => {
                        // Assign to self: the API validates the assignee is an admin.
                        const me = await run('assign',
                          () => ApiService.adminUpdateSupportTicket(detail.ticket.id, { assigned_to: currentUser?.uid }),
                          'Assigned to you.');
                        if (me) void refreshDetail(detail.ticket.id);
                      }}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-[#0E3B40] text-xs font-bold rounded-2xl btn-press"
                    >
                      Assign to me
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {detail.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-2xl border p-4 ${
                        m.internal
                          ? 'bg-amber-50 border-amber-300'
                          : m.author_type === 'admin'
                            ? 'bg-[#E8F5F6] border-[#147A84]/25'
                            : 'bg-white border-slate-200'
                      }`}
                    >
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                        {m.internal && <Lock className="w-3 h-3" />}
                        {m.internal ? 'Internal note (admins only)' : m.author_type} · {formatWhen(m.created_at)}
                      </p>
                      <p className="text-sm text-[#0E3B40] whitespace-pre-wrap mt-1">{m.body}</p>
                    </div>
                  ))}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                  <label className={labelClass} htmlFor="admin-reply">Reply to requester</label>
                  <textarea id="admin-reply" value={reply} onChange={(e) => setReply(e.target.value)} rows={4} maxLength={5000} className={inputClass} />
                  <button
                    type="button"
                    disabled={busy !== '' || reply.trim().length < 2}
                    onClick={async () => {
                      const result = await run('reply', () => ApiService.adminReplySupportTicket(detail.ticket.id, reply.trim()));
                      if (result) {
                        showToast(`Reply sent (notification: ${result.notification_status || 'in-app'}).`, 'success');
                        setReply('');
                        void refreshDetail(detail.ticket.id);
                      }
                    }}
                    className="px-4 py-2.5 bg-[#147A84] hover:bg-[#0E5C63] disabled:opacity-50 text-white text-xs font-bold rounded-xl btn-press"
                  >
                    Send reply
                  </button>
                </div>

                <div className="bg-amber-50 rounded-2xl border border-amber-200 p-4 space-y-3">
                  <label className={labelClass} htmlFor="admin-note">Internal note (never shown to the requester)</label>
                  <textarea id="admin-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={5000} className={inputClass} />
                  <button
                    type="button"
                    disabled={busy !== '' || note.trim().length < 2}
                    onClick={async () => {
                      const result = await run('note', () => ApiService.adminNoteSupportTicket(detail.ticket.id, note.trim()), 'Internal note added.');
                      if (result) { setNote(''); void refreshDetail(detail.ticket.id); }
                    }}
                    className="px-4 py-2.5 bg-amber-700 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl btn-press"
                  >
                    Add internal note
                  </button>
                </div>

                {detail.audit_log?.length > 0 && (
                  <div className="bg-white rounded-2xl border border-slate-200 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">Audit log</h3>
                    <ul className="mt-2 space-y-1">
                      {detail.audit_log.map((entry) => (
                        <li key={entry.id} className="text-xs text-slate-600">
                          {formatWhen(entry.created_at)} · {entry.action} · {entry.actor_type}
                          {entry.actor_uid ? ` (${entry.actor_uid})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            ) : (
              <section className="space-y-3">
                {queue === null ? (
                  loadError ? null : <p className="text-sm text-slate-600">Loading…</p>
                ) : tickets.length === 0 ? (
                  <p className="text-sm text-slate-600">No tickets match these filters.</p>
                ) : tickets.map((ticket) => (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => openTicket(ticket.id)}
                    className="w-full bg-white rounded-2xl border border-slate-200 p-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50/60 btn-press"
                  >
                    <span>
                      <span className="block text-xs font-bold uppercase tracking-wider text-[#147A84]">
                        {ticket.reference} · {categoryLabel(ticket.category)} · {ticket.priority} · {formatWhen(ticket.created_at)}
                      </span>
                      <span className="block font-bold text-[#0E3B40] text-sm mt-0.5">{ticket.subject}</span>
                      <span className="block text-xs text-slate-600">
                        {ticket.requester.type === 'guest' ? 'Guest' : 'Signed-in user'}
                        {ticket.assigned_to ? ` · assigned ${ticket.assigned_to}` : ' · unassigned'}
                      </span>
                    </span>
                    <StatusPill status={ticket.status} />
                  </button>
                ))}
              </section>
            )}
          </>
        )}

        {tab === 'articles' && (
          <section className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => startEdit(null)} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">
                New article
              </button>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={async () => {
                  const result = await run('seed', () => ApiService.adminSeedHelpArticles());
                  if (result) { showToast(result.message, 'success'); void loadArticles(); }
                }}
                className="px-4 py-2.5 bg-white border border-slate-200 text-[#0E3B40] text-xs font-bold rounded-xl btn-press"
              >
                Seed default articles
              </button>
            </div>
            <p className="text-xs text-slate-600 flex items-center gap-1.5">
              <BookOpen className="w-4 h-4" />
              English is the source language; Hausa/Yoruba/Igbo/Pidgin fall back to English until translated here.
            </p>

            {editing && articleForm && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-bold text-[#0E3B40]">{editing === 'new' ? 'New help article' : `Edit ${editing}`}</h2>
                {editing === 'new' && (
                  <div>
                    <label className={labelClass} htmlFor="article-slug">Slug (blank = from English title)</label>
                    <input id="article-slug" value={articleForm.slug} onChange={(e) => setArticleForm((f) => ({ ...f, slug: e.target.value }))} className={inputClass} />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass} htmlFor="article-category">Category</label>
                    <input id="article-category" value={articleForm.category} onChange={(e) => setArticleForm((f) => ({ ...f, category: e.target.value }))} className={inputClass} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="article-sort">Sort order</label>
                    <input id="article-sort" type="number" value={articleForm.sort_order} onChange={(e) => setArticleForm((f) => ({ ...f, sort_order: e.target.value }))} className={inputClass} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {LANGS.map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setArticleLang(code)}
                      className={`min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold btn-press ${articleLang === code ? 'bg-[#147A84] text-white' : 'bg-slate-100 text-[#0E3B40]'}`}
                    >
                      {label}{articleForm.translations[code]?.title ? ' ✓' : ''}
                    </button>
                  ))}
                </div>
                <div>
                  <label className={labelClass} htmlFor="article-title">Title ({articleLang})</label>
                  <input id="article-title" value={articleForm.translations[articleLang]?.title || ''} onChange={setTranslation('title')} maxLength={200} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass} htmlFor="article-body">Body ({articleLang})</label>
                  <textarea id="article-body" value={articleForm.translations[articleLang]?.body || ''} onChange={setTranslation('body')} rows={10} maxLength={20000} className={inputClass} />
                </div>
                <label className="flex items-center gap-2 text-sm font-semibold text-[#0E3B40]">
                  <input
                    type="checkbox"
                    checked={articleForm.published}
                    onChange={(e) => setArticleForm((f) => ({ ...f, published: e.target.checked }))}
                  />
                  Published (visible in the help centre)
                </label>
                <div className="flex gap-2">
                  <button type="button" disabled={busy !== ''} onClick={saveArticle} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] disabled:opacity-50 text-white text-xs font-bold rounded-xl btn-press">
                    Save article
                  </button>
                  <button type="button" onClick={() => { setEditing(null); setArticleForm(null); }} className="px-4 py-2.5 bg-slate-100 text-[#0E3B40] text-xs font-bold rounded-xl btn-press">
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {articles === null ? (
              articlesError ? (
                <div role="alert" className="bg-white p-5 rounded-2xl border border-red-200 text-center space-y-3">
                  <p className="text-sm font-bold text-red-700">{articlesError}</p>
                  <button type="button" onClick={() => loadArticles()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
                </div>
              ) : <p className="text-sm text-slate-600">Loading…</p>
            ) : articles.length === 0 ? (
              <p className="text-sm text-slate-600">No articles yet. Seed the defaults or create one.</p>
            ) : articles.map((article) => (
              <div key={article.slug} className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#147A84]">
                    {helpCategoryLabel(article.category)} · {article.slug} · {article.published ? 'published' : 'draft'}
                    {article.available_languages?.length > 1 ? ` · ${article.available_languages.join(', ')}` : ''}
                  </p>
                  <p className="font-bold text-[#0E3B40] text-sm mt-0.5">{article.title}</p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button type="button" onClick={() => startEdit(article)} className="px-3 py-2 bg-slate-100 text-[#0E3B40] text-xs font-bold rounded-xl btn-press">
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy !== ''}
                    onClick={async () => {
                      const result = await run(`del-${article.slug}`, () => ApiService.adminDeleteHelpArticle(article.slug), 'Article deleted.');
                      if (result) void loadArticles();
                    }}
                    className="px-3 py-2 bg-red-50 text-red-700 text-xs font-bold rounded-xl btn-press"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
