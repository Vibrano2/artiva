import React, { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck, Briefcase, CalendarClock, Clock, Copy, MapPin, MessageCircle,
  Share2, ShieldCheck, Star, Tag, X,
} from 'lucide-react';
import { Header } from '../components/Header';
import { DemoBadge } from '../components/DemoBadge';
import { FavoriteButton, useFavoriteIds } from '../components/FavoriteButton';
import { ScheduleFields, schedulePayload } from '../components/ScheduleFields';
import { OrgBookingPicker } from '../components/OrgBookingPicker';
import { TrustChips } from '../components/TrustBadges';
import { ProChip } from '../components/ProChip';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo, resolveApiUrl } from '../services';
import { setPageMeta } from '../utils/seo';

export const PENDING_PROFILE_HIRE_KEY = 'artiva_pending_profile_hire';
export const PROFILE_ATTRIBUTION_KEY = 'artiva_profile_attribution';

/**
 * Public artisan profile, reachable without login at /artisan/:slug.
 * Hire CTA: signed-out visitors go to login and return here afterwards;
 * signed-in clients book directly (matched job, escrow checkout next).
 */
export function PublicArtisanProfileScreen({ slug }) {
  const { navigateTo, currentUser, showToast } = useApp();
  const { favoriteIds, toggleFavorite, favoritesEnabled } = useFavoriteIds();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [hireOpen, setHireOpen] = useState(false);
  const [description, setDescription] = useState('');
  const [budget, setBudget] = useState('');
  const [location, setLocation] = useState('');
  const [orgBooking, setOrgBooking] = useState(null);
  const [schedule, setSchedule] = useState({ mode: 'asap', scheduledFor: '', durationMinutes: 120 });
  const [booking, setBooking] = useState(false);

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await ApiService.getPublicProfile(slug);
      setProfile(data);
      if (data) {
        setPageMeta({
          title: `${data.name}, ${data.trade}${data.city ? ` in ${data.city}` : ''} | Artiva`,
          description: data.bio
            || `Hire ${data.name}, a verified ${data.trade}${data.city ? ` in ${data.city}` : ''}, on Artiva with protected escrow payment.`,
          canonicalPath: `/artisan/${data.slug}`,
          image: data.photo_url || undefined,
        });
      }
    } catch (err) {
      setLoadError(err?.status === 404
        ? 'This profile is not available. The artisan may not be verified yet, or has hidden their profile.'
        : (err?.message || 'Profile could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => { void load(); }, [load]);

  const shareUrl = profile ? `${window.location.origin}/artisan/${profile.slug}` : '';
  const shareText = profile
    ? `Hire ${profile.name}, a verified ${profile.trade}${profile.city ? ` in ${profile.city}` : ''}, on Artiva: ${shareUrl}`
    : '';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Profile link copied.', 'success');
    } catch {
      showToast(shareUrl, 'info');
    }
  };

  const shareNative = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: profile.name, text: shareText, url: shareUrl }); } catch { /* dismissed */ }
    } else {
      await copyLink();
    }
  };

  const handleHire = () => {
    if (!currentUser) {
      try { window.sessionStorage.setItem(PENDING_PROFILE_HIRE_KEY, profile.slug); } catch { /* ignore */ }
      showToast('Sign in to hire this artisan, you will come back to this profile.', 'info');
      navigateTo('login');
      return;
    }
    if (currentUser.role === 'artisan') {
      showToast('Artisan accounts cannot hire from a public profile. Sign in as a client.', 'error');
      return;
    }
    setHireOpen(true);
  };

  const submitHire = async () => {
    if (!description.trim()) { showToast('Describe the work you need done.', 'error'); return; }
    const amount = Number(budget);
    if (!Number.isFinite(amount) || amount <= 0) { showToast('Enter your budget for this job (₦).', 'error'); return; }
    if (orgBooking?.org_id && !orgBooking.property_id) { showToast('Select the property this booking is for, or book as personal.', 'error'); return; }
    if (!orgBooking?.org_id && !location.trim()) { showToast('Enter the address/area where the work will be done.', 'error'); return; }
    if (schedule.mode === 'scheduled' && !schedule.scheduledFor) {
      showToast('Pick a date and time, or choose as soon as possible.', 'error');
      return;
    }
    setBooking(true);
    try {
      const result = await ApiService.bookFromProfile(profile.slug, {
        description: description.trim(),
        budget: amount,
        ...(orgBooking?.org_id
          ? { org_id: orgBooking.org_id, property_id: orgBooking.property_id }
          : { location: location.trim() }),
        ...schedulePayload(schedule),
      });
      if (result.approval_required) {
        showToast(result.message || 'Approval requested. The artisan has not been booked yet.', 'info');
        setHireOpen(false);
        navigateTo('organizations');
        return;
      }
      showToast(result.message || 'Booked. Pay through escrow to confirm.', 'success');
      setHireOpen(false);
      navigateTo('chat_screen', { job: result.job });
    } catch (err) {
      showToast(err?.message || 'Booking failed. Please try again.', 'error');
    } finally {
      setBooking(false);
    }
  };

  const openCatalogueService = (service) => {
    try {
      window.sessionStorage.setItem(PROFILE_ATTRIBUTION_KEY, JSON.stringify({
        slug: profile.slug, artisanId: profile.id,
      }));
    } catch { /* attribution is best-effort */ }
    navigateTo('catalogue', { path: `/catalogue/${service.slug}`, routeParams: { slug: service.slug } });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F8F8]">
        <Header title="Artisan profile" backTo="public_directory" />
        <div className="flex justify-center py-20">
          <div className="w-10 h-10 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#F4F8F8]">
        <Header title="Artisan profile" backTo="public_directory" />
        <main className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="text-xl font-bold text-[#0E3B40]">Profile not available</h1>
          <p className="text-sm text-slate-500">{loadError}</p>
          <button
            type="button"
            onClick={() => navigateTo('public_directory')}
            className="px-5 py-3 rounded-2xl bg-[#147A84] text-white text-sm font-bold btn-press"
          >
            Browse verified artisans
          </button>
        </main>
      </div>
    );
  }

  const place = [profile.service_areas?.[0], profile.city].filter(Boolean).join(', ');

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-28">
      <Header title="Artisan profile" backTo="public_directory" />
      <main className="max-w-md mx-auto px-4 py-5 space-y-5">
        <section className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs">
          <div className="flex items-start gap-4">
            {profile.photo_url ? (
              <img loading="lazy" decoding="async" src={profile.photo_url} alt={profile.name} className="w-20 h-20 rounded-2xl object-cover" />
            ) : (
              <div className="w-20 h-20 rounded-2xl bg-[#E8F5F6] flex items-center justify-center text-2xl font-bold text-[#147A84]">
                {profile.name.charAt(0)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-bold text-[#0E3B40] flex items-center gap-1.5">
                <span className="truncate">{profile.name}</span>
                {profile.is_demo
                  ? <DemoBadge show />
                  : <BadgeCheck className="w-5 h-5 text-[#147A84] flex-shrink-0" aria-label="Verified" />}
              </h1>
              <p className="text-sm font-semibold text-slate-600">{profile.trade}</p>
              {profile.is_demo && (
                <p className="text-xs font-semibold text-purple-800 mt-1">
                  Demo profile for testing only. Not a real artisan.
                </p>
              )}
              {place && (
                <p className="text-xs text-slate-500 flex items-center gap-1 mt-1">
                  <MapPin className="w-3.5 h-3.5" /> {place}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <ProChip artisan={profile} />
                <TrustChips artisan={profile} maxBadges={6} />
              </div>
              <p className="text-xs mt-1.5">
                {profile.is_available
                  ? <span className="text-emerald-600 font-bold">Available now</span>
                  : <span className="text-slate-500 font-bold">Currently unavailable</span>}
              </p>
            </div>
            {favoritesEnabled && (
              <FavoriteButton
                isFavorite={favoriteIds.has(profile.id)}
                onToggle={() => toggleFavorite(profile)}
                label={profile.name}
              />
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 mt-5 text-center">
            <div className="bg-slate-50 rounded-2xl py-3 px-1">
              <p className="text-base font-bold text-[#0E3B40] flex items-center justify-center gap-1">
                {profile.review_count ? <>{profile.rating}<Star className="w-4 h-4 text-amber-500 fill-current" /></> : '-'}
              </p>
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                {profile.review_count ? `${profile.review_count} review${profile.review_count === 1 ? '' : 's'}` : 'No reviews yet'}
              </p>
            </div>
            <div className="bg-slate-50 rounded-2xl py-3 px-1">
              <p className="text-base font-bold text-[#0E3B40]">{profile.completed_jobs}</p>
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Jobs done</p>
            </div>
            <div className="bg-slate-50 rounded-2xl py-3 px-1">
              <p className="text-base font-bold text-[#0E3B40]">{profile.experience_years || '-'}</p>
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Years exp.</p>
            </div>
          </div>

          {(profile.response_time || profile.availability?.label) && (
            <div className="mt-4 space-y-1.5 text-xs text-slate-600">
              {profile.response_time && (
                <p className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-[#147A84]" /> {profile.response_time.label}</p>
              )}
              {profile.availability?.label && (
                <p className="flex items-center gap-1.5"><CalendarClock className="w-3.5 h-3.5 text-[#147A84]" /> {profile.availability.label}</p>
              )}
            </div>
          )}

          {profile.trust_badges?.length > 0 && (
            <div className="mt-4 bg-[#F4F8F8] rounded-2xl p-3.5 space-y-1.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Trust tier: {profile.trust_tier_label || 'Verified'}, how badges are earned
              </p>
              {profile.trust_badges.map((badge) => (
                <p key={badge.id} className="text-[11px] text-slate-600">
                  <strong className="text-[#0E3B40]">{badge.label}:</strong> {badge.criteria}
                </p>
              ))}
            </div>
          )}

          {profile.bio && <p className="text-sm text-slate-600 leading-relaxed mt-4 whitespace-pre-line">{profile.bio}</p>}

          {profile.services?.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-4">
              {profile.services.map((s) => (
                <span key={s} className="text-[11px] font-bold bg-[#E8F5F6] text-[#0E3B40] px-2.5 py-1 rounded-full">{s}</span>
              ))}
            </div>
          )}

          <div className="flex gap-2 mt-5">
            <button type="button" onClick={shareNative} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-[#0E3B40] flex items-center justify-center gap-1.5 btn-press">
              <Share2 className="w-3.5 h-3.5" /> Share
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
              target="_blank" rel="noreferrer"
              className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-[#0E3B40] flex items-center justify-center gap-1.5 btn-press"
            >
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
            </a>
            <button type="button" onClick={copyLink} className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-[#0E3B40] flex items-center justify-center gap-1.5 btn-press">
              <Copy className="w-3.5 h-3.5" /> Copy link
            </button>
          </div>
        </section>

        {profile.portfolio?.length > 0 && (
          <section>
            <h2 className="text-sm font-bold text-[#0E3B40] mb-2.5">Work photos</h2>
            <div className="grid grid-cols-3 gap-2">
              {profile.portfolio.map((photo, i) => (
                <img
                  key={photo.url}
                  src={resolveApiUrl(photo.url)}
                  alt={`${profile.name} work ${i + 1}`}
                  loading="lazy"
                  className="w-full aspect-square object-cover rounded-2xl border border-slate-200/80"
                />
              ))}
            </div>
          </section>
        )}

        {profile.catalogue_services?.length > 0 && (
          <section>
            <h2 className="text-sm font-bold text-[#0E3B40] mb-2.5 flex items-center gap-1.5">
              <Tag className="w-4 h-4 text-[#147A84]" /> Fixed-price services
            </h2>
            <div className="space-y-2">
              {profile.catalogue_services.map((service) => (
                <button
                  key={service.id}
                  type="button"
                  onClick={() => openCatalogueService(service)}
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
          <h2 className="text-sm font-bold text-[#0E3B40] mb-2.5">Reviews</h2>
          {profile.reviews?.length ? (
            <div className="space-y-2">
              {profile.reviews.map((review, i) => (
                <article key={`${review.client_first_name}-${i}`} className="bg-white rounded-2xl border border-slate-200/80 p-4">
                  <p className="text-xs font-bold text-[#0E3B40] flex items-center gap-1.5">
                    {review.client_first_name}
                    <span className="inline-flex items-center gap-0.5 text-amber-500">
                      {review.rating}<Star className="w-3.5 h-3.5 fill-current" />
                    </span>
                    {review.trade && <span className="text-slate-500 font-semibold">· {review.trade}</span>}
                  </p>
                  {review.text && <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{review.text}</p>}
                </article>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500 bg-white rounded-2xl border border-slate-200/80 p-4">
              No reviews yet, completed jobs on Artiva will show here.
            </p>
          )}
        </section>

        <p className="text-[11px] text-slate-500 flex items-start gap-1.5 px-1">
          <ShieldCheck className="w-4 h-4 text-[#147A84] flex-shrink-0" />
          Payment is held in escrow and only released when you confirm the job is done.
          Keep communication and payment inside Artiva.
        </p>
      </main>

      <div className="fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur-md border-t border-slate-200/80 px-4 py-3 z-40">
        <div className="max-w-md mx-auto">
          <button
            type="button"
            onClick={handleHire}
            disabled={!profile.is_available}
            className="w-full py-3.5 rounded-2xl bg-[#147A84] text-white text-sm font-bold btn-press disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Briefcase className="w-4 h-4" />
            {profile.is_available ? `Hire ${profile.name.split(' ')[0]}` : 'Currently unavailable'}
          </button>
        </div>
      </div>

      {hireOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0E3B40]">Hire {profile.name}</h2>
              <button type="button" onClick={() => setHireOpen(false)} aria-label="Close" className="p-2 rounded-full hover:bg-slate-100 btn-press">
                <X className="w-5 h-5" />
              </button>
            </div>
            <label className="block space-y-1.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">What do you need done?</span>
              <textarea
                value={description} onChange={(e) => setDescription(e.target.value)} rows={3}
                placeholder="e.g. Kitchen sink leaking under the cabinet"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Your budget (₦)</span>
              <input
                type="number" min="1" inputMode="numeric" value={budget}
                onChange={(e) => setBudget(e.target.value)} placeholder="25000"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
              />
              <span className="block text-[11px] text-slate-500">
                Plus ₦500 platform fee and 1% guarantee levy at checkout. Held in escrow until you confirm completion.
              </span>
            </label>
            <OrgBookingPicker value={orgBooking} onChange={setOrgBooking} />
            {!orgBooking?.org_id && (
            <label className="block space-y-1.5">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Address / area</span>
              <input
                value={location} onChange={(e) => setLocation(e.target.value)}
                placeholder="Life Camp, Abuja"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
              />
            </label>
            )}
            <ScheduleFields value={schedule} onChange={setSchedule} />
            <button
              type="button" onClick={submitHire} disabled={booking}
              className="w-full py-3.5 rounded-2xl bg-[#147A84] text-white text-sm font-bold btn-press disabled:opacity-50"
            >
              {booking ? 'Booking…' : 'Book this artisan'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
