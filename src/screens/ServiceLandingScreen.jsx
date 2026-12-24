import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Star, Tag } from 'lucide-react';
import { Header } from '../components/Header';
import { PublicArtisanCard } from './ArtisanDirectoryScreen';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';
import { setPageMeta } from '../utils/seo';

/**
 * Trade/city landing page (/services/:trade/:city) — public, no login.
 * Stats come from real records; empty combinations show an honest
 * not-found state with a post-a-job path.
 */
export function ServiceLandingScreen({ trade, city }) {
  const { navigateTo } = useApp();
  const [landing, setLanding] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(async () => {
    if (!trade || !city) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await ApiService.getServiceLanding(trade, city);
      setLanding(data);
      if (data) {
        setPageMeta({
          title: `${data.trade} in ${data.city} — Verified Artisans | Artiva`,
          description: `Find verified ${data.trade} artisans in ${data.city} on Artiva, with protected escrow payment.`,
          canonicalPath: data.url,
        });
      }
    } catch (err) {
      setLoadError(err?.status === 404
        ? 'We do not have verified artisans or fixed-price services for this trade and city yet.'
        : (err?.message || 'This page could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [trade, city]);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F8F8]">
        <Header title="Services" backTo="public_directory" />
        <div className="flex justify-center py-20">
          <div className="w-10 h-10 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (!landing) {
    return (
      <div className="min-h-screen bg-[#F4F8F8]">
        <Header title="Services" backTo="public_directory" />
        <main className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="text-xl font-bold text-[#0E3B40]">Not available here yet</h1>
          <p className="text-sm text-slate-500">{loadError}</p>
          <div className="flex flex-col gap-2">
            <button type="button" onClick={() => navigateTo('post_job')} className="px-5 py-3 rounded-2xl bg-[#147A84] text-white text-sm font-bold btn-press">
              Post a job instead
            </button>
            <button type="button" onClick={() => navigateTo('public_directory')} className="px-5 py-3 rounded-2xl border border-slate-200 bg-white text-sm font-bold text-[#0E3B40] btn-press">
              Browse verified artisans
            </button>
          </div>
        </main>
      </div>
    );
  }

  const { stats } = landing;
  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-10">
      <Header title={`${landing.trade} in ${landing.city}`} backTo="public_directory" />
      <main className="max-w-md mx-auto px-4 py-5 space-y-5">
        <div>
          <h1 className="text-xl font-bold text-[#0E3B40]">{landing.trade} in {landing.city}</h1>
          <p className="text-sm text-slate-500 mt-1">
            {stats.artisan_count} verified artisan{stats.artisan_count === 1 ? '' : 's'}
            {stats.review_count
              ? <> · rated {stats.average_rating}<Star className="w-3.5 h-3.5 inline text-amber-500 fill-current -mt-0.5" /> from {stats.review_count} reviews</>
              : ''}
            {stats.completed_jobs ? ` · ${stats.completed_jobs} jobs done` : ''}
            {stats.price_from_kobo ? ` · fixed prices from ${formatKobo(stats.price_from_kobo)}` : ''}
          </p>
        </div>

        {landing.catalogue_services.length > 0 && (
          <section>
            <h2 className="text-sm font-bold text-[#0E3B40] mb-2.5 flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-[#147A84]" /> Fixed-price services
            </h2>
            <div className="space-y-2">
              {landing.catalogue_services.map((service) => (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => navigateTo('catalogue', {
                    path: `/catalogue/${service.slug}`,
                    routeParams: { slug: service.slug },
                  })}
                  className="w-full bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between gap-3 text-left btn-press"
                >
                  <span>
                    <span className="block text-sm font-bold text-[#0E3B40]">{service.title}</span>
                    <span className="block text-[11px] text-slate-500">About {service.duration_minutes} mins</span>
                  </span>
                  <span className="text-sm font-bold text-[#147A84]">{formatKobo(service.base_price_kobo)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section>
          <h2 className="text-sm font-bold text-[#0E3B40] mb-2.5">Verified artisans</h2>
          {landing.artisans.length ? (
            <div className="space-y-2.5">
              {landing.artisans.map((artisan) => <PublicArtisanCard key={artisan.id} artisan={artisan} />)}
            </div>
          ) : (
            <p className="text-sm text-slate-500 bg-white rounded-2xl border border-slate-200/80 p-4">
              No verified artisans listed here yet — book a fixed-price service above or post a job.
            </p>
          )}
        </section>

        <p className="text-[11px] text-slate-500 flex items-start gap-1.5 px-1">
          <ShieldCheck className="w-4 h-4 text-[#147A84] flex-shrink-0" />
          Payment is held in escrow and only released when you confirm the job is done.
        </p>
      </main>
    </div>
  );
}
