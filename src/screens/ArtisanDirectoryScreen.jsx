import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, MapPin, Search, Star } from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { setPageMeta } from '../utils/seo';
import { TrustChips, TIER_OPTIONS } from '../components/TrustBadges';
import { ProChip } from '../components/ProChip';
import { DemoBadge, isDemoArtisan } from '../components/DemoBadge';

export function PublicArtisanCard({ artisan }) {
  const { navigateTo } = useApp();
  const place = [artisan.service_areas?.[0], artisan.city].filter(Boolean).join(', ');
  return (
    <button
      type="button"
      onClick={() => navigateTo('public_artisan_profile', {
        path: `/artisan/${artisan.slug}`,
        routeParams: { slug: artisan.slug },
      })}
      className="w-full bg-white rounded-3xl border border-slate-200/80 p-4 flex items-center gap-3.5 text-left btn-press shadow-xs"
    >
      {artisan.photo_url ? (
        <img loading="lazy" decoding="async" src={artisan.photo_url} alt={artisan.name} className="w-14 h-14 rounded-2xl object-cover flex-shrink-0" />
      ) : (
        <div className="w-14 h-14 rounded-2xl bg-[#E8F5F6] flex items-center justify-center text-xl font-bold text-[#147A84] flex-shrink-0">
          {artisan.name.charAt(0)}
        </div>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="text-sm font-bold text-[#0E3B40] truncate">{artisan.name}</span>
          {isDemoArtisan(artisan)
            ? <DemoBadge show />
            : <BadgeCheck className="w-4 h-4 text-[#147A84] flex-shrink-0" aria-label="Verified" />}
        </span>
        <span className="block text-xs font-semibold text-slate-600">{artisan.trade}</span>
        {place && (
          <span className="flex items-center gap-1 text-[11px] text-slate-500 mt-0.5">
            <MapPin className="w-3 h-3" /> {place}
          </span>
        )}
        <span className="flex items-center gap-2 text-[11px] mt-1">
          {artisan.review_count ? (
            <span className="inline-flex items-center gap-0.5 font-bold text-amber-600">
              {artisan.rating}<Star className="w-3 h-3 fill-current" />
              <span className="text-slate-500 font-semibold">({artisan.review_count})</span>
            </span>
          ) : <span className="text-slate-500 font-semibold">No reviews yet</span>}
          <span className="text-slate-500 font-semibold">{artisan.completed_jobs} jobs done</span>
          {artisan.is_available
            ? <span className="text-emerald-600 font-bold">Available</span>
            : <span className="text-slate-500 font-bold">Unavailable</span>}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 mt-1.5">
          <ProChip artisan={artisan} />
          <TrustChips artisan={artisan} />
        </span>
      </span>
    </button>
  );
}

/** Public directory of verified artisans, no login needed (/artisans). */
export function ArtisanDirectoryScreen() {
  const { navigateTo } = useApp();
  const [artisans, setArtisans] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [trade, setTrade] = useState('');
  const [city, setCity] = useState('');
  const [tier, setTier] = useState('All');
  const [sort, setSort] = useState('recommended');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  useEffect(() => {
    setPageMeta({
      title: 'Verified Artisans | Artiva',
      description: 'Browse verified local artisans on Artiva, ratings, completed jobs and protected escrow payment.',
      canonicalPath: '/artisans',
    });
  }, []);

  const load = useCallback(async (nextPage = 1) => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await ApiService.getPublicArtisans({
        trade: trade.trim() || undefined,
        city: city.trim() || undefined,
        search: search.trim() || undefined,
        tier,
        sort,
        page: nextPage,
      });
      setArtisans(data.artisans || []);
      setTotal(data.total || 0);
      setPage(data.page || nextPage);
      setTotalPages(data.total_pages || 1);
    } catch (err) {
      setLoadError(err?.message || 'Artisans could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [trade, city, search, tier, sort]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(1); }, 300);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-10">
      <Header title="Verified artisans" backTo="home" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-5 space-y-4 list-stagger">
        <div>
          <h1 className="text-xl font-bold text-[#0E3B40]">Verified artisans</h1>
          <p className="text-sm text-slate-600 mt-1">
            Identity-verified profiles with real ratings and completed jobs.
            Payment is held in escrow until you confirm the work is done.
          </p>
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2 bg-white border border-slate-200 rounded-2xl px-3.5 py-3">
            <Search className="w-4 h-4 text-slate-500" />
            <input
              value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, trade or service"
              aria-label="Search artisans by name, trade or service"
              type="search"
              className="flex-1 min-h-[44px] bg-transparent text-sm font-semibold text-[#0E3B40] focus:outline-hidden"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={tier} onChange={(e) => setTier(e.target.value)}
              aria-label="Trust tier"
              className="min-w-0 p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
            >
              {TIER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <select
              value={sort} onChange={(e) => setSort(e.target.value)}
              aria-label="Sort artisans"
              className="min-w-0 p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
            >
              <option value="recommended">Recommended</option>
              <option value="tier">Trust tier</option>
              <option value="rating">Highest rated</option>
              <option value="completed">Most jobs done</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={trade} onChange={(e) => setTrade(e.target.value)}
              placeholder="Trade" aria-label="Filter by trade"
              className="min-w-0 p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
            />
            <input
              value={city} onChange={(e) => setCity(e.target.value)}
              placeholder="City" aria-label="Filter by city"
              className="min-w-0 p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-10 h-10 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" role="status" aria-label="Loading artisans" />
          </div>
        ) : loadError ? (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 text-center space-y-3">
            <p className="text-sm text-slate-600">{loadError}</p>
            <button type="button" onClick={() => load(1)} className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#147A84] text-white text-sm font-bold btn-press">
              Try again
            </button>
          </div>
        ) : artisans.length ? (
          <>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              {total} verified artisan{total === 1 ? '' : 's'}
            </p>
            <div className="grid gap-2.5 md:grid-cols-2">
              {artisans.map((artisan) => <PublicArtisanCard key={artisan.id} artisan={artisan} />)}
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button" disabled={page <= 1} onClick={() => load(page - 1)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold btn-press disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="text-xs font-bold text-slate-500">Page {page} of {totalPages}</span>
                <button
                  type="button" disabled={page >= totalPages} onClick={() => load(page + 1)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold btn-press disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-6 text-center space-y-3">
            <p className="text-sm font-bold text-[#0E3B40]">No verified artisans match yet</p>
            <p className="text-sm text-slate-500">
              Try a different trade or city, or post a job and we will match you when an artisan is available.
            </p>
            <button type="button" onClick={() => navigateTo('post_job')} className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#147A84] text-white text-sm font-bold btn-press">
              Post a job
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
