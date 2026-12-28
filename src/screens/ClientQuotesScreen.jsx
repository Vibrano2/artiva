import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { artisanLocationText } from '../utils/artisanLocation';
import { Header } from '../components/Header';
import { OfflineBanner } from '../components/OfflineBanner';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { TrustChips } from '../components/TrustBadges';
import { useApp } from '../context/AppContext';
import {
  ApiService, formatNaira, formatScheduled, formatDurationMinutes,
  normalizeTrade, PLATFORM_FEE_NAIRA, quoteTimeLeft,
} from '../services';
import {
  AlertTriangle, ArrowRight, Award, CalendarClock, CheckCircle2, Clock,
  FileText, Heart, MapPin, RefreshCw, ShieldCheck, Star, Timer, Users, XCircle,
} from 'lucide-react';

const QUOTE_STATUS_META = {
  submitted: { label: 'Quote received', classes: 'bg-[#E8F5F6] text-[#147A84]' },
  pending: { label: 'Quote received', classes: 'bg-[#E8F5F6] text-[#147A84]' },
  active: { label: 'Quote received', classes: 'bg-[#E8F5F6] text-[#147A84]' },
  accepted: { label: 'Accepted', classes: 'bg-emerald-100 text-emerald-800' },
  declined: { label: 'Declined', classes: 'bg-slate-100 text-slate-500' },
  rejected: { label: 'Declined', classes: 'bg-slate-100 text-slate-500' },
  withdrawn: { label: 'Withdrawn', classes: 'bg-slate-100 text-slate-500' },
  expired: { label: 'Expired', classes: 'bg-amber-100 text-amber-900' },
};

const ROUND_BANNERS = {
  expired: {
    Icon: Timer,
    classes: 'bg-amber-50 border-amber-200 text-amber-900',
    text: 'The quote deadline has passed. You can extend it once to keep collecting (and accepting) quotes, convert this job to normal matching, or cancel it.',
  },
  closed: {
    Icon: XCircle,
    classes: 'bg-slate-100 border-slate-200 text-slate-700',
    text: 'This quote round is closed and the job was cancelled. No payment was taken.',
  },
  converted: {
    Icon: RefreshCw,
    classes: 'bg-[#E8F5F6] border-[#147A84]/30 text-[#0E3B40]',
    text: 'This job was converted to normal matching. Pick an artisan from your matches to continue.',
  },
};

function artisanName(artisan) {
  if (!artisan) return 'Artisan';
  return artisan.name || `${artisan.first_name || ''} ${artisan.last_name || ''}`.trim() || 'Artisan';
}

export function ClientQuotesScreen() {
  const { navigateTo, activeJob, showToast, t } = useApp();
  const jobId = activeJob?.job_id || activeJob?.id || null;

  const [round, setRound] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [sort, setSort] = useState('price');
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(null); // 'accept' | 'close' | 'extend' | 'invite'
  const [actionError, setActionError] = useState(null);
  const [confirmQuote, setConfirmQuote] = useState(null);
  const [closeAction, setCloseAction] = useState(null);
  const [extendHours, setExtendHours] = useState(24);
  const [showInvite, setShowInvite] = useState(false);
  const [favorites, setFavorites] = useState(null);
  const [favoritesError, setFavoritesError] = useState(null);
  const [inviteSelection, setInviteSelection] = useState([]);
  const [inviteResult, setInviteResult] = useState(null);

  const load = useCallback(async (silent = false) => {
    if (!jobId) { setLoading(false); return; }
    if (!silent) { setLoading(true); setLoadError(null); }
    try {
      setRound(await ApiService.getQuotes(jobId));
    } catch (err) {
      if (!silent) setLoadError(err?.message || 'Quotes could not be loaded.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [jobId]);

  useEffect(() => { load(); }, [load]);

  const quoteStatus = round?.quote_status || round?.job?.quote_status || activeJob?.quote_status || null;
  const isOpen = quoteStatus === 'open';

  // Keep the countdown fresh and poll for new quotes while the round is open.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, []);
  useEffect(() => {
    if (!isOpen) return undefined;
    const poll = setInterval(() => load(true), 30_000);
    return () => clearInterval(poll);
  }, [isOpen, load]);

  const job = round?.job || activeJob;
  const quotes = useMemo(() => {
    const list = [...(round?.quotes || [])];
    if (sort === 'price') list.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    else if (sort === 'rating') {
      list.sort((a, b) => Number(b.artisan?.reputation_score || 0) - Number(a.artisan?.reputation_score || 0));
    } else {
      list.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    }
    return list;
  }, [round, sort]);

  const acceptedQuote = quotes.find(
    (q) => q.status === 'accepted' || (job?.accepted_quote_id && q.id === job.accepted_quote_id)
  );
  const deadline = round?.quote_deadline || job?.quote_deadline || null;
  const invitedCount = round?.invited_count ?? job?.invited_count ?? null;

  if (!jobId) {
    return (
      <div className="min-h-screen bg-[#F4F8F8] pb-12">
        <Header title={t('dashboard.quotes')} backTo="client_dash" />
        <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-10">
          <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-3">
            <FileText className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="font-bold text-[#0E3B40]">No quote request selected</h3>
            <p className="text-xs text-slate-500">
              Open a quote-mode job from your dashboard to see the quotes artisans sent you.
            </p>
            <button
              onClick={() => navigateTo('client_dash')}
              className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl"
            >
              Go to Dashboard
            </button>
          </div>
        </main>
      </div>
    );
  }

  const handleAccept = async () => {
    if (!confirmQuote) return;
    setBusy('accept');
    setActionError(null);
    try {
      const result = await ApiService.acceptQuote(jobId, confirmQuote.id);
      if (result.approval_required) {
        setConfirmQuote(null);
        showToast(result.message || 'Approval requested. Nobody has been matched yet.', 'info');
        navigateTo('organizations');
        return;
      }
      const agreedPrice = result.agreed_price ?? confirmQuote.price;
      if (!result.match_id) {
        // Accepted server-side but we cannot open checkout without a match.
        setConfirmQuote(null);
        showToast('Quote accepted. Open the job from your dashboard to continue to payment.', 'success');
        await load(true);
        return;
      }
      showToast(`Quote accepted at ${formatNaira(agreedPrice)}. Continue to secure payment.`, 'success');
      navigateTo('checkout', {
        job: { ...(result.job || job), budget: agreedPrice, job_value: agreedPrice },
        artisan: { ...confirmQuote.artisan, match_id: result.match_id, match_status: 'accepted' },
        matchId: result.match_id,
      });
    } catch (err) {
      setActionError(err?.message || 'That quote could not be accepted. Please try again.');
      setConfirmQuote(null);
      load(true);
    } finally {
      setBusy(null);
    }
  };

  const handleClose = async () => {
    if (!closeAction) return;
    setBusy('close');
    setActionError(null);
    try {
      const result = await ApiService.closeQuoteRound(jobId, closeAction);
      if (closeAction === 'convert') {
        showToast('Converted to matching, here are your matched artisans.', 'success');
        navigateTo('match_list', { job: result.job || job });
      } else {
        showToast('Quote request cancelled. No payment was taken.', 'success');
        navigateTo('client_dash');
      }
    } catch (err) {
      setActionError(err?.message || 'The quote round could not be closed. Please try again.');
      setCloseAction(null);
      load(true);
    } finally {
      setBusy(null);
    }
  };

  const handleExtend = async () => {
    setBusy('extend');
    setActionError(null);
    try {
      await ApiService.extendQuoteRound(jobId, extendHours);
      showToast(`Deadline extended by ${extendHours} hours.`, 'success');
      await load(true);
    } catch (err) {
      setActionError(err?.message || 'The deadline could not be extended.');
    } finally {
      setBusy(null);
    }
  };

  const openInvite = async () => {
    setShowInvite((v) => !v);
    setInviteResult(null);
    if (favorites !== null) return;
    setFavoritesError(null);
    try {
      setFavorites(await ApiService.getFavorites());
    } catch (err) {
      setFavorites([]);
      setFavoritesError(err?.message || 'Favorites could not be loaded.');
    }
  };

  const quotedArtisanIds = new Set(quotes.map((q) => q.artisan?.uid).filter(Boolean));
  const invitableFavorites = (favorites || []).filter((fav) => {
    if (quotedArtisanIds.has(fav.uid)) return false;
    const favTrade = normalizeTrade(fav.trade) || fav.trade;
    const jobTrade = normalizeTrade(job?.trade) || job?.trade;
    return !jobTrade || favTrade === jobTrade;
  });

  const handleInvite = async () => {
    if (!inviteSelection.length) return;
    setBusy('invite');
    setActionError(null);
    setInviteResult(null);
    try {
      const result = await ApiService.inviteToQuote(jobId, inviteSelection);
      const invited = result.invited_count ?? result.invited?.length ?? null;
      const skipped = result.skipped?.length ?? result.rejected?.length ?? result.errors?.length ?? null;
      setInviteResult(
        result.message
        || (invited != null
          ? `${invited} favorite${invited === 1 ? '' : 's'} invited${skipped ? `, ${skipped} could not be invited (already invited, unavailable, or round full)` : ''}.`
          : 'Invitations sent to the selected favorites.')
      );
      setInviteSelection([]);
      await load(true);
    } catch (err) {
      setActionError(err?.message || 'Those favorites could not be invited.');
    } finally {
      setBusy(null);
    }
  };

  const banner = ROUND_BANNERS[quoteStatus];

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('dashboard.quotes')} backTo="client_dash" />
      <OfflineBanner onRetry={() => load()} />

      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4">
        {/* Job summary */}
        <section className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif]">{job?.trade || 'Trade'} job</h2>
              <p className="text-xs text-slate-500 line-clamp-2">{job?.description || 'Job request'}</p>
            </div>
            <span className={`px-2.5 py-1 text-[11px] font-extrabold uppercase rounded-full flex-shrink-0 ${
              isOpen ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
            }`}>
              {quoteStatus ? `Quotes ${quoteStatus}` : 'Quotes'}
            </span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600">
            {job?.location && (
              <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5 text-[#147A84]" />{job.location}</span>
            )}
            <span>Target budget: <strong className="text-[#0E3B40]">{formatNaira(job?.budget)}</strong></span>
            {job?.scheduled_for
              ? <span className="flex items-center gap-1"><CalendarClock className="w-3.5 h-3.5 text-[#147A84]" />{formatScheduled(job.scheduled_for)}</span>
              : job?.urgency && <span>{job.urgency}</span>}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600 border-t border-slate-100 pt-2">
            <span className="flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-[#147A84]" />
              {invitedCount != null ? `${invitedCount} artisan${invitedCount === 1 ? '' : 's'} invited` : 'Artisans invited'}
            </span>
            <span className="flex items-center gap-1">
              <FileText className="w-3.5 h-3.5 text-[#147A84]" />
              {quotes.length} quote{quotes.length === 1 ? '' : 's'} received
            </span>
            {deadline && (
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#147A84]" />
                {isOpen ? quoteTimeLeft(deadline, now) : `Closed ${formatScheduled(deadline)}`}
              </span>
            )}
          </div>
        </section>

        {quoteStatus === 'accepted' && (
          <div className="p-4 rounded-2xl border bg-emerald-50 border-emerald-200 text-emerald-900 text-xs font-semibold space-y-2">
            <p className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              {acceptedQuote
                ? `You accepted ${artisanName(acceptedQuote.artisan)}'s quote of ${formatNaira(acceptedQuote.price)}.`
                : 'You accepted a quote for this job.'}
            </p>
            <p className="font-medium">
              Payment is held in escrow until you confirm the job is done. Continue from your dashboard or the job chat.
            </p>
            <div className="flex gap-2 pt-1">
              {['matched', 'in_progress', 'completed'].includes(job?.status) && (
                <button
                  onClick={() => navigateTo('chat_screen', { job })}
                  className="px-3 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl"
                >
                  Open Job Chat
                </button>
              )}
              <button
                onClick={() => navigateTo('client_dash')}
                className="px-3 py-2 bg-white border border-emerald-200 text-emerald-900 text-xs font-bold rounded-xl"
              >
                Go to Dashboard
              </button>
            </div>
          </div>
        )}

        {banner && (
          <div className={`p-4 rounded-2xl border text-xs font-semibold space-y-2 ${banner.classes}`}>
            <p className="flex items-start gap-2">
              <banner.Icon className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{banner.text}</span>
            </p>
            {quoteStatus === 'converted' && (
              <button
                onClick={() => navigateTo('match_list', { job })}
                className="px-3 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl"
              >
                View Matched Artisans
              </button>
            )}
            {quoteStatus === 'closed' && (
              <button
                onClick={() => navigateTo('post_job')}
                className="px-3 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl"
              >
                Post a New Job
              </button>
            )}
          </div>
        )}

        {actionError && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-semibold rounded-xl">
            {actionError}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif]">Quotes received</h3>
          <div className="flex items-center gap-1">
            {[['price', 'Price'], ['rating', 'Rating'], ['newest', 'Newest']].map(([value, label]) => (
              <button
                key={value}
                onClick={() => setSort(value)}
                aria-pressed={sort === value}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                  sort === value
                    ? 'bg-[#147A84] text-white border-[#147A84]'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              onClick={() => load()}
              className="p-2 text-slate-500 hover:text-[#147A84] rounded-full hover:bg-slate-100"
              title="Refresh quotes"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {loading ? (
          <SkeletonLoader type="card" count={3} />
        ) : loadError ? (
          <div role="alert" className="bg-white p-8 rounded-3xl border border-red-200 text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-red-500 mx-auto" />
            <h4 className="font-bold text-[#0E3B40]">Couldn&apos;t load quotes</h4>
            <p className="text-xs text-slate-500">{loadError}</p>
            <button onClick={() => load()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl">
              Try Again
            </button>
          </div>
        ) : quotes.length === 0 ? (
          <div className="bg-white p-8 rounded-3xl border border-slate-200 text-center space-y-3">
            <FileText className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="font-bold text-[#0E3B40]">No quotes yet</h4>
            <p className="text-xs text-slate-500 leading-relaxed">
              {isOpen
                ? `Invited artisans have until the deadline to send a sealed quote${deadline ? ` (${quoteTimeLeft(deadline, now).toLowerCase()})` : ''}. We'll notify you as quotes arrive, or invite a favorite artisan below.`
                : 'No artisan sent a quote before this round ended.'}
            </p>
            {isOpen && (
              <button onClick={() => load()} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl">
                Refresh
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3.5 list-stagger">
            {quotes.map((quote) => {
              const artisan = quote.artisan || {};
              const meta = QUOTE_STATUS_META[quote.status] || QUOTE_STATUS_META.submitted;
              const canAccept = isOpen && !['accepted', 'declined', 'rejected', 'withdrawn', 'expired'].includes(quote.status);
              const target = Number(job?.budget || 0);
              const diffPct = target > 0 && quote.price != null
                ? Math.round(((quote.price - target) / target) * 100)
                : null;
              return (
                <article
                  key={quote.id}
                  className={`bg-white rounded-2xl p-4 border shadow-xs space-y-3 ${
                    quote.status === 'accepted' ? 'border-emerald-300 ring-2 ring-emerald-100' : 'border-slate-100'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="relative flex-shrink-0">
                      {artisan.work_photos?.[0] ? (
                        <img loading="lazy" decoding="async" src={artisan.work_photos[0]} alt={artisanName(artisan)} className="w-14 h-14 rounded-2xl object-cover border border-slate-100" />
                      ) : (
                        <div className="w-14 h-14 rounded-2xl bg-slate-200" aria-hidden="true" />
                      )}
                      {(artisan.is_verified || artisan.verified) && (
                        <span className="absolute -bottom-1 -right-1 bg-[#147A84] text-white p-0.5 rounded-full ring-2 ring-white" title="Identity reviewed">
                          <ShieldCheck className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-bold text-[#0E3B40] truncate">{artisanName(artisan)}</h4>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold uppercase flex-shrink-0 ${meta.classes}`}>
                          {meta.label}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#147A84]">
                        {artisan.trade || job?.trade}
                        {artisanLocationText(artisan) ? ` • ${artisanLocationText(artisan)}` : ''}
                      </p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-[11px] font-semibold text-slate-600">
                        <span className="flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 fill-[#FAB804] text-[#D59F0F]" />
                          {artisan.reputation_score ? `${artisan.reputation_score} rating` : 'Not rated yet'}
                        </span>
                        <span className="flex items-center gap-1">
                          <Award className="w-3.5 h-3.5 text-[#147A84]" />
                          {Number(artisan.completed_jobs || 0)} jobs done
                        </span>
                        {(artisan.is_verified || artisan.verified) && <span>Identity reviewed</span>}
                      </div>
                      <TrustChips artisan={artisan} className="mt-1.5" />
                    </div>
                  </div>

                  {artisan.work_photos?.length > 1 && (
                    <div className="flex gap-2">
                      {artisan.work_photos.slice(0, 4).map((photo, i) => (
                        <img loading="lazy" decoding="async" key={i} src={photo} alt={`Work sample ${i + 1}`} className="w-16 h-16 rounded-xl object-cover border border-slate-100" />
                      ))}
                    </div>
                  )}

                  <div className="flex items-end justify-between gap-3 bg-[#F4F8F8] rounded-xl px-3 py-2.5">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Quote price</p>
                      <p className="text-xl font-extrabold text-[#0E3B40] font-['Outfit',sans-serif]">{formatNaira(quote.price)}</p>
                    </div>
                    {diffPct != null && (
                      <p className="text-[11px] font-semibold text-slate-500 text-right">
                        {diffPct === 0
                          ? 'Matches your target'
                          : `${Math.abs(diffPct)}% ${diffPct > 0 ? 'above' : 'below'} your ${formatNaira(target)} target`}
                      </p>
                    )}
                  </div>

                  {quote.message && (
                    <p className="text-xs text-slate-600 leading-relaxed border-l-2 border-[#147A84] pl-3">
                      “{quote.message}”
                    </p>
                  )}

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-600">
                    {quote.estimated_duration_minutes && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#147A84]" />
                        About {formatDurationMinutes(quote.estimated_duration_minutes)}
                      </span>
                    )}
                    {quote.earliest_availability && (
                      <span className="flex items-center gap-1">
                        <CalendarClock className="w-3.5 h-3.5 text-[#147A84]" />
                        Earliest: {formatScheduled(quote.earliest_availability)}
                      </span>
                    )}
                    {quote.created_at && <span>Sent {formatScheduled(quote.created_at)}</span>}
                  </div>

                  {canAccept && (
                    <button
                      onClick={() => { setActionError(null); setConfirmQuote(quote); }}
                      disabled={busy !== null}
                      className="w-full py-3 bg-[#147A84] hover:bg-[#0E5C63] text-white text-sm font-extrabold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-50 btn-press"
                    >
                      Accept this quote <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Round management */}
        {(isOpen || quoteStatus === 'expired') && !loading && !loadError && (
          <section className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
            <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif]">Manage this quote round</h3>

            {isOpen && (
              <div className="space-y-2">
                <button
                  onClick={openInvite}
                  className="w-full py-2.5 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5"
                >
                  <Heart className="w-3.5 h-3.5" /> Invite a favorite artisan
                </button>
                {showInvite && (
                  <div className="space-y-2 border border-slate-100 rounded-xl p-3">
                    {favorites === null ? (
                      <p className="text-xs text-slate-500">Loading your favorites…</p>
                    ) : favoritesError ? (
                      <p className="text-xs text-red-600">{favoritesError}</p>
                    ) : invitableFavorites.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No favorite {job?.trade} artisans left to invite. Favorites who already quoted are not shown;
                        anyone already invited or unavailable will be skipped by the server.
                      </p>
                    ) : (
                      <>
                        {invitableFavorites.map((fav) => {
                          const selected = inviteSelection.includes(fav.uid);
                          return (
                            <label key={fav.uid} className="flex items-center gap-2.5 text-xs font-semibold text-[#0E3B40] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selected}
                                onChange={() => setInviteSelection((prev) => (
                                  selected ? prev.filter((id) => id !== fav.uid) : [...prev, fav.uid]
                                ))}
                                className="w-4 h-4 accent-[#147A84]"
                              />
                              <span className="flex-1 truncate">
                                {`${fav.first_name || ''} ${fav.last_name || ''}`.trim() || fav.name || 'Artisan'}
                                <span className="text-slate-500 font-medium"> • {fav.trade}</span>
                              </span>
                            </label>
                          );
                        })}
                        <button
                          onClick={handleInvite}
                          disabled={!inviteSelection.length || busy !== null}
                          className="w-full py-2.5 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50"
                        >
                          {busy === 'invite' ? 'Inviting…' : `Invite selected (${inviteSelection.length})`}
                        </button>
                      </>
                    )}
                    {inviteResult && <p className="text-xs font-semibold text-emerald-700">{inviteResult}</p>}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <select
                value={extendHours}
                onChange={(e) => setExtendHours(Number(e.target.value))}
                className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-[#0E3B40]"
                aria-label="Extension length"
              >
                {[6, 12, 24, 48].map((h) => <option key={h} value={h}>Extend by {h} hours</option>)}
              </select>
              <button
                onClick={handleExtend}
                disabled={busy !== null}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-[#0E3B40] text-xs font-bold rounded-xl disabled:opacity-50"
              >
                {busy === 'extend' ? 'Extending…' : 'Extend deadline'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500 -mt-2">The deadline can be extended once.</p>

            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100">
              <button
                onClick={() => setCloseAction('convert')}
                disabled={busy !== null}
                className="py-2.5 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl disabled:opacity-50"
              >
                Convert to matching
              </button>
              <button
                onClick={() => setCloseAction('cancel')}
                disabled={busy !== null}
                className="py-2.5 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl disabled:opacity-50"
              >
                Cancel job
              </button>
            </div>
          </section>
        )}
      </main>

      {/* Accept confirmation */}
      {confirmQuote && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md space-y-4 animate-fade-in">
            <h3 className="font-extrabold text-[#0E3B40] font-['Outfit',sans-serif] text-lg">
              Accept {artisanName(confirmQuote.artisan)}&apos;s quote?
            </h3>
            <div className="bg-[#F4F8F8] rounded-2xl p-4 text-sm space-y-2">
              <div className="flex justify-between"><span>Quote price</span><span className="font-bold">{formatNaira(confirmQuote.price)}</span></div>
              <div className="flex justify-between"><span>Platform fee</span><span className="font-bold">{formatNaira(PLATFORM_FEE_NAIRA)}</span></div>
              <div className="flex justify-between font-extrabold border-t border-slate-200 pt-2">
                <span>Escrow total</span>
                <span>{formatNaira((confirmQuote.price || 0) + PLATFORM_FEE_NAIRA)}</span>
              </div>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              The ₦500 platform fee is Artiva&apos;s charge to you, and the 1% guarantee levy funds the guarantee fund. The artisan&apos;s 10% commission (7% on Artiva Pro) is deducted from their payout, not added to your total. You&apos;ll pay this total into escrow next; it is released to the artisan only when you
              confirm the job is done. The other quotes will be declined and this can&apos;t be undone.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setConfirmQuote(null)}
                disabled={busy === 'accept'}
                className="py-3 bg-slate-100 text-slate-700 text-sm font-bold rounded-2xl disabled:opacity-50"
              >
                Not yet
              </button>
              <button
                onClick={handleAccept}
                disabled={busy === 'accept'}
                className="py-3 bg-[#147A84] hover:bg-[#0E5C63] text-white text-sm font-extrabold rounded-2xl disabled:opacity-50"
              >
                {busy === 'accept' ? 'Accepting…' : 'Accept & pay'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Close-round confirmation */}
      {closeAction && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md space-y-4 animate-fade-in">
            <h3 className="font-extrabold text-[#0E3B40] font-['Outfit',sans-serif] text-lg">
              {closeAction === 'convert' ? 'Convert to normal matching?' : 'Cancel this job?'}
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {closeAction === 'convert'
                ? 'The quote round closes, invited artisans are told, and we rank available artisans for you to pick from at your target budget instead.'
                : 'The quote round closes, invited artisans are told, and the job is cancelled. No payment has been taken, so there is nothing to refund.'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setCloseAction(null)}
                disabled={busy === 'close'}
                className="py-3 bg-slate-100 text-slate-700 text-sm font-bold rounded-2xl disabled:opacity-50"
              >
                Keep quotes open
              </button>
              <button
                onClick={handleClose}
                disabled={busy === 'close'}
                className={`py-3 text-white text-sm font-extrabold rounded-2xl disabled:opacity-50 ${
                  closeAction === 'convert' ? 'bg-[#147A84] hover:bg-[#0E5C63]' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {busy === 'close' ? 'Working…' : closeAction === 'convert' ? 'Convert' : 'Cancel job'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
