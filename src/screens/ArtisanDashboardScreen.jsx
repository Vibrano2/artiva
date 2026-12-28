import React, { useState, useEffect } from 'react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { OfflineBanner } from '../components/OfflineBanner';
import { WhatsAppAlertsToggle } from '../components/WhatsAppAlertsToggle';
import { PushAlertsToggle } from '../components/PushAlertsToggle';
import { ReferralCard } from '../components/ReferralCard';
import { AvailabilityEditor } from '../components/AvailabilityEditor';
import { UpcomingJobs } from '../components/UpcomingJobs';
import { TrustProgress } from '../components/TrustProgress';
import { OnboardingChecklistCard } from '../components/OnboardingChecklistCard';
import { Lock, DollarSign, Award, Star, ShieldCheck, Power, MessageSquare, FileText, MapPin, Scale, Wallet, ChevronRight, Repeat, Inbox, Tag, Globe, LifeBuoy, Crown, Package } from 'lucide-react';

export function ArtisanDashboardScreen({ artisanId }) {
  const { navigateTo, currentUser, showToast, t } = useApp();
  const targetUid = artisanId || currentUser?.uid;

  const [stats, setStats] = useState(null);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [jobs, setJobs] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const [pendingQuoteInvites, setPendingQuoteInvites] = useState(null);
  const [pendingCatalogueInvites, setPendingCatalogueInvites] = useState(null);

  useEffect(() => {
    loadDashboard();
  }, [targetUid]);

  const loadDashboard = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [data, artisanJobs] = await Promise.all([
        ApiService.getArtisanDashboard(targetUid),
        ApiService.getJobs(),
      ]);
      setStats(data);
      setAvailable(Boolean(data.is_available));
      setJobs(artisanJobs);
      // Badge only, a failed inbox fetch must not break the dashboard.
      ApiService.getQuoteInbox()
        .then((invitations) => setPendingQuoteInvites(
          invitations.filter((inv) => inv.quote_status === 'open' && !inv.my_quote).length
        ))
        .catch(() => setPendingQuoteInvites(null));
      ApiService.getCatalogueInbox()
        .then((invitations) => setPendingCatalogueInvites(
          invitations.filter((inv) => inv.status === 'invited' && inv.catalogue_status === 'open').length
        ))
        .catch(() => setPendingCatalogueInvites(null));
      setLoading(false);
    } catch (err) {
      setLoading(false);
      setLoadError(err?.message || 'Dashboard could not be loaded.');
      showToast('Error loading artisan dashboard: ' + (err?.message || 'unknown error'), 'error');
    }
  };

  const handleToggleAvailability = async () => {
    const newStatus = !available;
    setAvailable(newStatus);
    try {
      await ApiService.updateAvailability(targetUid, newStatus);
      showToast(newStatus ? 'You are now ONLINE & taking jobs!' : 'Status set to Offline', newStatus ? 'success' : 'info');
    } catch {
      setAvailable(!newStatus);
      showToast('Failed to update availability', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('common.dashboard')} />
      <OfflineBanner onRetry={loadDashboard} />

      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-5 motion-stagger">
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-card flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="font-bold text-[#0E3B40] text-base font-['Outfit',sans-serif]">
                {currentUser?.first_name} {currentUser?.last_name}
              </h2>
              <span className="p-0.5 bg-[#147A84] text-white rounded-full" title="Profile approved">
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
            </div>

            <p className="text-xs text-[#147A84] font-semibold">{currentUser?.trade} • {currentUser?.location}</p>
          </div>

          <button
            onClick={handleToggleAvailability}
            className={`min-h-[44px] px-3 py-2 rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-all btn-press shadow-xs ${
              available
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <Power className={`w-3.5 h-3.5 ${available ? 'text-emerald-600' : 'text-slate-600'}`} />
            <span>{available ? 'Available' : 'Offline'}</span>
          </button>
        </div>

        <TrustProgress />

        <OnboardingChecklistCard />

        <WhatsAppAlertsToggle />
        <PushAlertsToggle />

        <button
          onClick={() => navigateTo('recurring_plans')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Repeat className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.recurring')}</span>
              <span className="block text-xs text-slate-600">Accept and manage recurring clients</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('artisan_quotes')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Inbox className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">
                Quote Invitations
                {pendingQuoteInvites > 0 && (
                  <span className="ml-2 px-2 py-0.5 bg-amber-100 text-amber-900 text-xs font-extrabold rounded-full">
                    {pendingQuoteInvites} awaiting your quote
                  </span>
                )}
              </span>
              <span className="block text-xs text-slate-600">Send sealed quotes for jobs you&apos;re invited to</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>


        <button
          onClick={() => navigateTo('artisan_catalogue')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Tag className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">
                Fixed-Price Bookings
                {pendingCatalogueInvites > 0 && (
                  <span className="ml-2 px-2 py-0.5 bg-amber-100 text-amber-900 text-xs font-extrabold rounded-full">
                    {pendingCatalogueInvites} awaiting accept
                  </span>
                )}
              </span>
              <span className="block text-xs text-slate-600">Opt in and accept catalogue jobs at the set price</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('artisan_public_profile')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Globe className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.publicProfile')}</span>
              <span className="block text-xs text-slate-600">Share your link, add work photos, get hired directly</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <button
          onClick={() => navigateTo('artisan_pro')}
          className="w-full bg-white p-4 rounded-2xl border border-amber-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-amber-50 rounded-xl"><Crown className="w-4 h-4 text-amber-700" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">Artiva Pro</span>
              <span className="block text-xs text-slate-600">Lower commission, ranking boost, extra invites and profile analytics</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <UpcomingJobs jobs={jobs} onChanged={loadDashboard} />

        <AvailabilityEditor />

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

        {loading ? (
          <SkeletonLoader type="metrics" />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-amber-50 p-4 rounded-2xl border border-amber-200/80 shadow-xs space-y-1">
              <div className="flex items-center gap-1 text-xs font-bold text-amber-900 uppercase">
                <Lock className="w-3.5 h-3.5" />
                <span>{t('chat.heldInEscrow')}</span>
              </div>
              <p className="text-xl font-extrabold text-amber-950 font-['Outfit',sans-serif]">
                {stats ? `₦${Number(stats.held_total ?? 0).toLocaleString()}` : '-'}
              </p>
              <p className="text-xs text-amber-800 font-medium">Releases on client confirmation</p>
            </div>

            <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-200/80 shadow-xs space-y-1">
              <div className="flex items-center gap-1 text-xs font-bold text-emerald-900 uppercase">
                <DollarSign className="w-3.5 h-3.5" />
                <span>Released Total</span>
              </div>
              <p className="text-xl font-extrabold text-emerald-950 font-['Outfit',sans-serif]">
                {stats ? `₦${Number(stats.released_total ?? 0).toLocaleString()}` : '-'}
              </p>
              <p className="text-xs text-emerald-800 font-medium">Direct bank payout</p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <div className="flex items-center gap-1 text-xs font-bold text-[#0E3B40] uppercase">
                <Award className="w-3.5 h-3.5 text-[#147A84]" />
                <span>Jobs Done</span>
              </div>
              <p className="text-xl font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                {stats ? Number(stats.completed_jobs ?? 0) : '-'}
              </p>
              <p className="text-xs text-slate-600 font-medium">Verified completed</p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
              <div className="flex items-center gap-1 text-xs font-bold text-[#0E3B40] uppercase">
                <Star className="w-3.5 h-3.5 fill-[#FAB804] text-[#D59F0F]" />
                <span>Rating</span>
              </div>
              <p className="text-xl font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">
                {stats?.reputation_score == null ? 'Not rated' : `${stats.reputation_score} ★`}
              </p>
              <p className="text-xs text-slate-600 font-medium">Client satisfaction score</p>
            </div>
          </div>
        )}

        <button
          onClick={() => navigateTo('artisan_earnings')}
          className="w-full bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2.5">
            <span className="p-2 bg-[#E8F5F6] rounded-xl"><Wallet className="w-4 h-4 text-[#147A84]" /></span>
            <span>
              <span className="block font-bold text-xs text-[#0E3B40]">{t('dashboard.earnings')}</span>
              <span className="block text-xs text-slate-600">Held, pending and paid amounts with history</span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-600" />
        </button>

        <div className="space-y-3">
          <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif]">
            Active Client Matches
          </h3>

          <div className="space-y-2.5">
            {loadError && !loading ? (
              <div role="alert" className="bg-white p-6 rounded-2xl border border-red-200 text-center text-xs text-red-700 space-y-3">
                <p>Couldn&apos;t load your dashboard: {loadError}</p>
                <button onClick={loadDashboard} className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white font-bold rounded-xl">
                  Try Again
                </button>
              </div>
            ) : loading ? (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-sm text-slate-600" role="status">Loading your matches…</div>
            ) : jobs.length === 0 ? (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-sm text-slate-600">
                No active job requests yet. Keep your status Online to receive incoming requests!
              </div>
            ) : (
              jobs.map((j) => (
                <div
                  key={j.job_id}
                  className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3 transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-[#0E3B40]">{j.trade} Request</span>
                        <span className={`px-2 py-0.5 text-xs font-extrabold rounded-full ${
                          j.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
                        }`}>
                          {j.status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">{j.description}</p>
                      <p className="text-xs text-[#147A84] font-semibold mt-0.5">📍 {j.location}</p>
                    </div>
                    <span className="text-sm font-bold text-[#0E3B40] flex-shrink-0">
                      ₦{(j.budget || 0).toLocaleString()}
                    </span>
                  </div>

                  {['matched', 'in_progress'].includes(j.status) && (
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100">
                      <button
                        onClick={() => navigateTo('chat_screen', { job: j })}
                        className="flex-1 py-2 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 hover:bg-[#147A84] hover:text-white transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Chat
                      </button>
                      <button
                        onClick={() => navigateTo('artisan_proforma', { job: j })}
                        className="flex-1 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 hover:bg-slate-200 transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        Proforma
                      </button>
                      <button
                        onClick={() => navigateTo('artisan_materials', { job: j })}
                        className="flex-1 py-2 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 hover:bg-[#147A84] hover:text-white transition-colors"
                      >
                        <Package className="w-3.5 h-3.5" />
                        Materials
                      </button>
                      <button
                        onClick={() => navigateTo('live_tracking', { job: j })}
                        className="py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 hover:bg-slate-200 transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        Arrival
                      </button>
                      <button
                        onClick={() => navigateTo('dispute_screen', { job: j })}
                        className="py-2 bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 hover:bg-amber-100 transition-colors"
                      >
                        <Scale className="w-3.5 h-3.5" />
                        {j.open_dispute_id ? 'Disputed' : 'Dispute'}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

      </main>
    </div>
  );
}
