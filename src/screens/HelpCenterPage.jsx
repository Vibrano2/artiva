import React, { useCallback, useEffect, useState } from 'react';
import { Footer } from '../components/Footer';
import { Navbar } from '../components/Navbar';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { ArrowLeft, ChevronRight, CircleHelp, LifeBuoy, Search, ShieldCheck } from 'lucide-react';
import { setFaqJsonLd, setPageMeta } from '../utils/seo';

const CATEGORY_LABELS = {
  payments_escrow: 'Payments & escrow',
  disputes_refunds: 'Disputes & refunds',
  safety: 'Safety',
  account_verification: 'Account & verification',
  jobs_quotes: 'Jobs & quotes',
  scheduling: 'Scheduling',
  catalogue: 'Fixed-price services',
  promo_wallet: 'Promo & wallet',
  payouts_earnings: 'Payouts & earnings',
  referrals: 'Referrals',
  support: 'Support',
};

export const helpCategoryLabel = (category) => CATEGORY_LABELS[category] || category;

/**
 * Help centre: public articles from /api/help (published only), with
 * search + category filters and per-article detail. Article language
 * follows the app language with English fallback (server-reported).
 */
export function HelpCenterPage({ initialSlug = null }) {
  const { navigateTo, t, language, showToast } = useApp();
  const [articles, setArticles] = useState(null);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [openArticle, setOpenArticle] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async (q, cat) => {
    try {
      const [list, cats] = await Promise.all([
        ApiService.getHelpArticles({ search: q, category: cat, lang: language }),
        ApiService.getHelpCategories(language),
      ]);
      setArticles(list);
      setCategories(cats);
      setLoadError(null);
    } catch (err) {
      setArticles([]);
      setLoadError(err?.message || t('support.loadError'));
    }
  }, [language, t]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(search.trim(), category); }, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, search, category]);

  useEffect(() => {
    if (!initialSlug) return;
    ApiService.getHelpArticle(initialSlug, language)
      .then((article) => { if (article) setOpenArticle(article); })
      .catch(() => showToast(t('support.loadError'), 'error'));
  }, [initialSlug, language, showToast, t]);

  // FAQ schema + canonical describe ONLY the article actually visible;
  // the list view (titles only) carries no FAQ schema.
  useEffect(() => {
    if (openArticle) {
      setPageMeta({
        title: `${openArticle.title} | Artiva Help Centre`,
        description: String(openArticle.body || '').slice(0, 160),
        canonicalPath: `/help-center/${openArticle.slug}`,
      });
      setFaqJsonLd(openArticle);
    } else {
      setFaqJsonLd(null);
    }
    return () => setFaqJsonLd(null);
  }, [openArticle]);

  const openDetail = async (slug) => {
    try {
      const article = await ApiService.getHelpArticle(slug, language);
      setOpenArticle(article);
      window.history.pushState({}, '', `/help-center/${slug}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err?.message || t('support.loadError'), 'error');
    }
  };

  const backToList = () => {
    setOpenArticle(null);
    window.history.pushState({}, '', '/help-center');
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col justify-between">
      <Navbar />
      <main className="flex-1">
        <section className="bg-splash-radial text-white py-14 px-4 sm:px-6 lg:px-8 text-center">
          <CircleHelp className="w-8 h-8 text-[#16D4C6] mx-auto mb-3" strokeWidth={1.6} />
          <h1 className="text-2xl sm:text-4xl font-extrabold font-['Outfit',sans-serif]">{t('support.title')}</h1>
          <p className="text-sm text-slate-200 max-w-xl mx-auto mt-2">{t('support.subtitle')}</p>
          {!openArticle && (
            <div className="max-w-xl mx-auto mt-6 relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('support.searchPlaceholder')}
                aria-label={t('support.searchPlaceholder')}
                className="w-full bg-white pl-11 pr-4 py-3 rounded-2xl text-sm text-[#0E3B40] focus:outline-hidden focus:ring-2 focus:ring-[#16D4C6]"
              />
            </div>
          )}
        </section>

        <section className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-5">
          {openArticle ? (
            <article className="bg-white rounded-2xl border border-slate-200 p-6">
              <button
                type="button"
                onClick={backToList}
                className="min-h-[44px] text-sm font-bold text-[#147A84] flex items-center gap-1 mb-2 btn-press"
              >
                <ArrowLeft className="w-4 h-4" /> {t('support.backToHelp')}
              </button>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#147A84]">
                {helpCategoryLabel(openArticle.category)}
              </p>
              <h2 className="text-xl font-extrabold text-[#0E3B40] font-['Outfit',sans-serif] mt-1">{openArticle.title}</h2>
              {openArticle.updated_at && (
                <p className="text-[11px] text-slate-500 mt-2">
                  Last updated{' '}
                  <time dateTime={openArticle.updated_at}>
                    {new Date(openArticle.updated_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}
                  </time>
                </p>
              )}
              {openArticle.language !== language && (
                <p className="text-[11px] text-slate-500 mt-2">
                  This article is not translated yet, so it is shown in English.
                </p>
              )}
              <div className="text-sm text-slate-600 leading-relaxed whitespace-pre-wrap mt-4">
                {openArticle.body}
              </div>
            </article>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCategory('')}
                  className={`min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold btn-press ${category === '' ? 'bg-[#147A84] text-white' : 'bg-white border border-slate-200 text-[#0E3B40]'}`}
                >
                  {t('support.allCategories')}
                </button>
                {categories.map(({ category: cat }) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat === category ? '' : cat)}
                    className={`min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold btn-press ${category === cat ? 'bg-[#147A84] text-white' : 'bg-white border border-slate-200 text-[#0E3B40]'}`}
                  >
                    {helpCategoryLabel(cat)}
                  </button>
                ))}
              </div>

              {articles === null ? (
                <p className="text-sm text-slate-500">{t('common.loading')}</p>
              ) : loadError ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-sm text-slate-600">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => load(search.trim(), category)}
                    className="mt-3 min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press"
                  >
                    {t('common.retry')}
                  </button>
                </div>
              ) : articles.length === 0 ? (
                <p className="text-sm text-slate-500">{t('support.noArticles')}</p>
              ) : (
                <div className="space-y-3">
                  {articles.map((article) => (
                    <a
                      key={article.slug}
                      href={`/help-center/${article.slug}`}
                      onClick={(e) => { e.preventDefault(); openDetail(article.slug); }}
                      className="w-full bg-white rounded-2xl border border-slate-200 p-5 text-left flex items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors btn-press"
                    >
                      <span>
                        <span className="block text-[11px] font-bold uppercase tracking-wider text-[#147A84]">
                          {helpCategoryLabel(article.category)}
                        </span>
                        <span className="block font-bold text-[#0E3B40] text-sm sm:text-base font-['Outfit',sans-serif] mt-0.5">
                          {article.title}
                        </span>
                      </span>
                      <ChevronRight className="w-5 h-5 text-[#147A84] flex-shrink-0" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              )}
            </>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <LifeBuoy className="w-5 h-5 text-[#147A84] flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-bold text-[#0E3B40] text-sm">{t('support.stillNeedHelp')}</h4>
                <p className="text-xs text-slate-500">{t('support.emergencyNote')}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigateTo('support')}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 bg-[#147A84] hover:bg-[#0E5C63] text-white text-sm font-bold rounded-xl btn-press"
            >
              {t('support.contactSupport')}
            </button>
          </div>

          <div className="bg-[#E8F5F6] border border-[#147A84]/20 rounded-2xl p-5 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#147A84] flex-shrink-0 mt-0.5" />
            <p className="text-xs text-[#0E3B40] leading-relaxed">
              For a job where payment is held, opening a dispute on the job freezes the funds while Artiva reviews it.
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
