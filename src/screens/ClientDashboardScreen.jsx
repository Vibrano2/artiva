import React, { useState, useEffect } from 'react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService, ALL_TRADES, normalizeTrade, userLocationText } from '../services';
import { LocationFields } from '../components/LocationFields';
import { ArtisanCard } from '../components/ArtisanCard';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { OfflineBanner } from '../components/OfflineBanner';
import { NoResponseTimer } from '../components/NoResponseTimer';
import { PushAlertsToggle } from '../components/PushAlertsToggle';
import { ReferralCard } from '../components/ReferralCard';
import { RebookSheet } from '../components/RebookSheet';
import { UpcomingJobs } from '../components/UpcomingJobs';
import { useFavoriteIds } from '../components/FavoriteButton';
import { Plus, MapPin, Wrench, ChevronRight, Clock, Scale, Receipt, Heart, Repeat, FileText, Wallet, Tag, Users, ShieldCheck, LifeBuoy, Building2, Package } from 'lucide-react';

export function ClientDashboardScreen() {
  const { navigateTo, currentUser, setCurrentUser, showToast, t } = useApp();
  const [selectedTrade, setSelectedTrade] = useState('All');
  const [artisans, setArtisans] = useState([]);
  const [activeJobs, setActiveJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [rebookJob, setRebookJob] = useState(null);
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationDraft, setLocationDraft] = useState({ city: '', area: '' });
  const [savingLocation, setSavingLocation] = useState(false);
  const savedLocationText = userLocationText(currentUser?.location);
  const openLocationEditor = () => {
    setLocationDraft({ city: currentUser?.location?.city || '', area: currentUser?.location?.area || '' });
    setEditingLocation(true);
  };
  const saveLocation = async () => {
    if (!locationDraft.city.trim()) { showToast(t('location.locationRequired'), 'error'); return; }
    setSavingLocation(true);
    try {
      const user = await ApiService.setLocation({ city: locationDraft.city.trim(), area: locationDraft.area.trim() });
      setCurrentUser(user);
      setEditingLocation(false);
      showToast(t('location.locationSaved'), 'success');
    } catch (err) {
      showToast(err?.message || t('common.errorGeneric'), 'error');
    } finally { setSavingLocation(false); }
  };
  const { favoriteIds, toggleFavorite, favoritesEnabled } = useFavoriteIds();

  const trades = ['All', ...ALL_TRADES];

  useEffect(() => {
    loadDashboardData();
  }, [selectedTrade]);

  const loadDashboardData = async () => {
    setLoading(true);
    setLoadError(null);
    // Artisans browsing is public (optional-auth): a stale session must
    // never turn the list into an auth error. Jobs are private; a 401
    // there is handled globally (session cleared, back to sign-in), so
    // it must not be mislabelled as an artisans failure either.
    try {
      const filter = selectedTrade !== 'All' ? { trade: selectedTrade } : {};
      const list = await ApiService.getArtisans(filter);
      setArtisans(Array.isArray(list) ? list : []);
    } catch {
      setArtisans([]);
      setLoadError(t('dashboard.artisansLoadError'));
    }
    try {
      const jobs = await ApiService.getJobs();
      setActiveJobs(Array.isArray(jobs) ? jobs : []);
    } catch (err) {
      setActiveJobs([]);
      if (err?.status !== 401) {
        showToast(t('dashboard.jobsLoadError'), 'error');
      }
    }
    setLoading(false);
  };

  const handleTradeSelect = (trade) => {
    setSelectedTrade(trade);
  };

  const openQuoteJobs = activeJobs.filter(
    (job) => job.mode === 'quotes' && job.quote_status === 'open'
  );

  const handleStartPostJob = (trade = 'Plumbers') => {
    navigateTo('post_job', { initialTrade: normalizeTrade(trade) || trade });
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-24">
      <Header />
      <OfflineBanner onRetry={loadDashboardData} />

      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-5 motion-stagger">
        <div className="bg-[#0E3B40] text-white p-5 rounded-3xl shadow-card relative overflow-hidden">
          <div className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl pointer-events-none" />
          
          <button type="button" onClick={openLocationEditor} className="flex items-center gap-1 text-xs font-semibold text-[#16D4C6] uppercase tracking-wider mb-1 min-h-[44px] btn-press text-left">
            <MapPin className="w-3.5 h-3.5" />
            <span>{savedLocationText || t('location.setLocation')}</span>
          </button>

          <h2 className="text-2xl font-extrabold font-['Outfit',sans-serif] leading-tight">
            {/* PRD v1.9 Section 4.2, Mrs. Amaka is the named client persona */}
            Hi, {currentUser?.first_name || 'there'}! 👋
          </h2>
          <p className="text-[13px] text-white/85 mt-1 leading-relaxed">
            Connect with identity-reviewed artisan profiles and protected job payments.
          </p>

          <button
            onClick={() => handleStartPostJob('Plumbers')}
            className="mt-4 px-4 py-3 bg-[#FAB804] hover:bg-[#FDC80B] text-[#0E3B40] font-extrabold text-xs rounded-xl flex items-center gap-2 shadow-gold-glow transition-all btn-press touch-target"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Post a Job (Under 60 Secs)</span>
          </button>
        </div>

        {(!savedLocationText || editingLocation) && (
          <section className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#0E3B40]">{t('location.addLocation')}</h3>
              <p className="text-xs text-slate-600 mt-0.5">{t('location.addLocationBody')}</p>
            </div>
            {editingLocation || !savedLocationText ? (<>
              <LocationFields
                city={editingLocation ? locationDraft.city : (locationDraft.city || '')}
                area={locationDraft.area}
                onChange={(next) => { setLocationDraft(next); setEditingLocation(true); }}
              />
              <div className="flex gap-2">
                <button type="button" onClick={saveLocation} disabled={savingLocation} className="btn-primary flex-1 disabled:opacity-50">
                  {savingLocation ? t('common.loading') : t('location.saveLocation')}
                </button>
                {savedLocationText && (
                  <button type="button" onClick={() => setEditingLocation(false)} className="btn-secondary flex-1">{t('common.cancel')}</button>
                )}
              </div>
            </>) : null}
          </section>
        )}

        <PushAlertsToggle />

        <button
          onClick={() => navigateTo('catalogue')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Tag className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('nav.fixedPrice')}</span>
              <span className="block text-xs text-slate-600">Book AC servicing, cleaning and more at a known price</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('public_directory')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Users className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">Verified Artisans</span>
              <span className="block text-xs text-slate-600">Browse public profiles, ratings and work photos</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('client_payments')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Receipt className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.payments')}</span>
              <span className="block text-xs text-slate-600">Escrow status, refunds and printable receipts</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('client_favorites')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-red-50 rounded-xl"><Heart className="w-4 h-4 text-red-500" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.favorites')}</span>
              <span className="block text-xs text-slate-600">Saved artisans for quick rebooking</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('recurring_plans')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Repeat className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.recurring')}</span>
              <span className="block text-xs text-slate-600">Weekly/monthly visits, pay per visit</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => (openQuoteJobs.length
            ? navigateTo('client_quotes', { job: openQuoteJobs[0] })
            : handleStartPostJob('Plumbers'))}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><FileText className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">
                Quote Requests
                {openQuoteJobs.length > 0 && (
                  <span className="ml-2 px-2 py-0.5 bg-amber-100 text-amber-900 text-xs font-extrabold rounded-full">
                    {openQuoteJobs.length} open
                  </span>
                )}
              </span>
              <span className="block text-xs text-slate-600">
                {openQuoteJobs.length
                  ? 'Compare sealed artisan quotes and pick one'
                  : 'Post a job and compare sealed artisan quotes'}
              </span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <UpcomingJobs jobs={activeJobs} onChanged={loadDashboardData} />

        <button
          onClick={() => navigateTo('wallet')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-emerald-50 rounded-xl"><Wallet className="w-4 h-4 text-emerald-700" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.wallet')}</span>
              <span className="block text-xs text-slate-600">Credit balance, expiry and history</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>


        <button
          onClick={() => navigateTo('safety_centre')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-red-50 rounded-xl"><ShieldCheck className="w-4 h-4 text-red-600" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.safetyCentre')}</span>
              <span className="block text-xs text-slate-600">Emergency contacts, blocked users, reports & SOS</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>


        <button
          onClick={() => navigateTo('client_materials')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Package className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('materials.title')}</span>
              <span className="block text-xs text-slate-600">{t('materials.dashboardNote')}</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('organizations')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Building2 className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('org.title')}</span>
              <span className="block text-xs text-slate-600">{t('org.dashboardNote')}</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

<button
          onClick={() => navigateTo('guarantee_claims')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><ShieldCheck className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('guarantee.myClaims')}</span>
              <span className="block text-xs text-slate-600">{t('guarantee.dashboardNote')}</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('support')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><LifeBuoy className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('support.contactSupport')}</span>
              <span className="block text-xs text-slate-600">{t('support.myTickets')}</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <ReferralCard />

        {activeJobs.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#147A84]" />
                Your Recent Jobs
              </h3>
            </div>

            <div className="space-y-2.5">
              {activeJobs.slice(0, 2).map((job) => (
                <div 
                  key={job.job_id} 
                  className="bg-white p-3.5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 hover:border-[#147A84] transition-all"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-bold text-xs text-[#0E3B40]">{job.trade} Repair</span>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-extrabold uppercase ${
                        job.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                      }`}>
                        {job.mode === 'catalogue' && job.catalogue_status
                          ? `fixed-price ${job.catalogue_status}`
                          : job.mode === 'quotes' && job.quote_status
                            ? `quotes ${job.quote_status}`
                            : job.status}
                      </span>
                    </div>
                    {job.status === 'matched' && job.noResponseDeadline && (
                      <div className="mb-1">
                        <NoResponseTimer
                          expiresAt={new Date(job.noResponseDeadline)}
                          hasResponded={job.artisan_responded}
                          refundStatus={job.refund_status || job.payment_status || job.escrow_status || null}
                        />
                      </div>
                    )}
                    <p className="text-xs text-slate-600 truncate">{job.description}</p>
                  </div>

                  <div className="flex flex-col gap-1.5 flex-shrink-0">
                    <button type="button" onClick={() => {
                    if (['in_progress', 'completed'].includes(job.status)) {
                      navigateTo('chat_screen', { job });
                    } else if (job.mode === 'catalogue' || job.catalogue_service_id) {
                      navigateTo('catalogue');
                    } else if (job.mode === 'quotes' && job.quote_status && job.quote_status !== 'converted') {
                      navigateTo('client_quotes', { job });
                    } else {
                      navigateTo('match_list', { job });
                    }
                  }} className="px-3 py-1.5 min-h-[44px] bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl flex items-center gap-1">
                      <span>View</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    {job.status === 'completed' && ['released', 'split_settled'].includes(String(job.escrow_status || '').toLowerCase()) && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setRebookJob(job); }}
                        className="px-3 py-1.5 bg-[#147A84] text-white text-xs font-bold rounded-xl flex items-center gap-1"
                      >
                        <Repeat className="w-3.5 h-3.5" />
                        <span>Book Again</span>
                      </button>
                    )}
                    {['held', 'disbursed_partial'].includes(String(job.escrow_status || '').toLowerCase()) && (
                      <button
                        onClick={(e) => { e.stopPropagation(); navigateTo('dispute_screen', { job }); }}
                        className="px-3 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold rounded-xl flex items-center gap-1"
                      >
                        <Scale className="w-3.5 h-3.5" />
                        <span>{job.open_dispute_id ? 'Dispute open' : 'Dispute'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif]">
              Select Trade Category
            </h3>
            <span className="text-xs text-slate-600 font-medium">Reviewed profiles</span>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-none">
            {trades.map((t) => (
              <button
                key={t}
                onClick={() => handleTradeSelect(t)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all btn-press ${
                  selectedTrade === t
                    ? 'bg-[#147A84] text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#0E3B40] text-base font-['Outfit',sans-serif]">
              Approved Artisans Nearby
            </h3>
            <span className="text-xs font-semibold text-[#147A84]">
              {artisans.length} Available
            </span>
          </div>

          {loading ? (
            <SkeletonLoader type="card" count={3} />
          ) : loadError ? (
            <div role="alert" className="bg-white p-8 rounded-3xl border border-red-200 text-center space-y-3">
              <Wrench className="w-10 h-10 text-red-300 mx-auto" />
              <h4 className="font-bold text-[#0E3B40]">Couldn&apos;t load artisans</h4>
              <p className="text-xs text-slate-600">{loadError}</p>
              <button
                onClick={loadDashboardData}
                className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl"
              >
                Try Again
              </button>
            </div>
          ) : artisans.length === 0 ? (
            <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-3">
              <Wrench className="w-10 h-10 text-slate-300 mx-auto" />
              <h4 className="font-bold text-[#0E3B40]">No artisans found for {selectedTrade}</h4>
              <p className="text-xs text-slate-600">Post a custom job request to get notified when an artisan opens availability.</p>
              <button
                onClick={() => handleStartPostJob(selectedTrade === 'All' ? 'Plumbers' : selectedTrade)}
                className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl"
              >
                Post Job Request
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {(Array.isArray(artisans) ? artisans : []).map((artisan) => (
                <ArtisanCard
                  key={artisan.uid}
                  artisan={artisan}
                  onSelect={() => handleStartPostJob(artisan.trade)}
                  isFavorite={favoriteIds.has(artisan.uid)}
                  onToggleFavorite={favoritesEnabled ? () => toggleFavorite(artisan) : undefined}
                />
              ))}
            </div>
          )}
        </div>
      </main>
      {rebookJob && <RebookSheet job={rebookJob} onClose={() => setRebookJob(null)} />}
    </div>
  );
}
