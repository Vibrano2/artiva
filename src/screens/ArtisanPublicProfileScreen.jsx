import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, BadgeCheck, Copy, Eye, Briefcase, ImagePlus,
  MessageCircle, Share2, Trash2,
} from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService, resolveApiUrl } from '../services';

/**
 * Artisan public-profile editor: bio, service areas, public toggle,
 * profile link (slug), portfolio photos (upload/reorder/delete, max 12),
 * share card, and own views/bookings-from-profile stats.
 * No QR code (no new dependency) — copy/share/WhatsApp link only.
 */
export function ArtisanPublicProfileScreen() {
  const { navigateTo, showToast } = useApp();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [bio, setBio] = useState('');
  const [areas, setAreas] = useState('');
  const [slug, setSlug] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef(null);

  const applyProfile = useCallback((data) => {
    setProfile(data);
    if (data) {
      setBio(data.bio || '');
      setAreas((data.service_areas || []).join(', '));
      setSlug(data.slug || '');
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      applyProfile(await ApiService.getMyPublicProfile());
    } catch (err) {
      setLoadError(err?.message || 'Your public profile could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [applyProfile]);

  useEffect(() => { void load(); }, [load]);

  const shareUrl = profile ? `${window.location.origin}/artisan/${profile.slug}` : '';
  const shareText = profile
    ? `Hire me on Artiva — verified artisan, payment held in escrow until the job is done: ${shareUrl}`
    : '';

  const save = async (payload, successMessage) => {
    setSaving(true);
    try {
      const result = await ApiService.updateMyPublicProfile(payload);
      applyProfile(result.profile);
      showToast(successMessage || result.message || 'Public profile updated.', 'success');
    } catch (err) {
      showToast(err?.message || 'Update failed. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveDetails = () => save({
    bio: bio.trim(),
    service_areas: areas.split(',').map((a) => a.trim()).filter(Boolean),
  }, 'Profile details saved.');

  const saveSlug = () => {
    if (slug.trim() === profile.slug) { showToast('That is already your profile link.', 'info'); return; }
    save({ slug: slug.trim().toLowerCase() }, 'Profile link updated. Your old link now redirects here.');
  };

  const togglePublic = () => save(
    { public_opt_out: !profile.public_opt_out },
    profile.public_opt_out
      ? 'Your profile is public again.'
      : 'Your profile is hidden. Clients can no longer find or book you from it.',
  );

  const onUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const result = await ApiService.uploadPortfolioPhoto(file);
      applyProfile(result.profile);
      showToast('Portfolio photo added.', 'success');
    } catch (err) {
      showToast(err?.message || 'Upload failed. Use a JPG, PNG or WebP under 5MB.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const movePhoto = async (index, delta) => {
    const order = profile.portfolio.map((_, i) => i);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target], order[index]];
    try {
      const result = await ApiService.reorderPortfolio(order);
      applyProfile(result.profile);
    } catch (err) {
      showToast(err?.message || 'Could not reorder photos.', 'error');
    }
  };

  const deletePhoto = async (index) => {
    try {
      const result = await ApiService.deletePortfolioPhoto(index);
      applyProfile(result.profile);
      showToast('Portfolio photo removed.', 'success');
    } catch (err) {
      showToast(err?.message || 'Could not remove photo.', 'error');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('Profile link copied.', 'success');
    } catch {
      showToast(shareUrl, 'info');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F8F8]">
        <Header title="Public profile" backTo="artisan_dash" />
        <div className="flex justify-center py-20">
          <div className="w-10 h-10 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#F4F8F8]">
        <Header title="Public profile" backTo="artisan_dash" />
        <main className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
          <p className="text-sm text-slate-600">{loadError}</p>
          <button type="button" onClick={load} className="px-5 py-2.5 rounded-xl bg-[#147A84] text-white text-xs font-bold btn-press">
            Try again
          </button>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-10">
      <Header title="Public profile" backTo="artisan_dash" />
      <main className="max-w-md mx-auto px-4 py-5 space-y-5">
        <section className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-base font-bold text-[#0E3B40] flex items-center gap-1.5">
                Your public profile
                {profile.is_verified && <BadgeCheck className="w-4 h-4 text-[#147A84]" />}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                {profile.is_public
                  ? 'Live — anyone with your link can view it and hire you.'
                  : profile.is_verified
                    ? 'Hidden — clients cannot find or book you from your profile.'
                    : 'Not public yet — profiles go live once your verification is approved.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!profile.public_opt_out}
              aria-label="Public profile visibility"
              onClick={togglePublic}
              disabled={saving}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex-shrink-0 disabled:opacity-50 ${profile.public_opt_out ? 'bg-slate-300' : 'bg-[#147A84]'}`}
            >
              <span className={`block w-5 h-5 rounded-full bg-white transition-transform ${profile.public_opt_out ? '' : 'translate-x-5'}`} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="bg-slate-50 rounded-2xl py-3">
              <p className="text-base font-bold text-[#0E3B40] flex items-center justify-center gap-1.5">
                <Eye className="w-4 h-4 text-[#147A84]" /> {profile.stats.views}
              </p>
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Profile views</p>
            </div>
            <div className="bg-slate-50 rounded-2xl py-3">
              <p className="text-base font-bold text-[#0E3B40] flex items-center justify-center gap-1.5">
                <Briefcase className="w-4 h-4 text-[#147A84]" /> {profile.stats.bookings_from_profile}
              </p>
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Bookings from profile</p>
            </div>
          </div>

          <div className="bg-[#E8F5F6] rounded-2xl p-3.5 space-y-2.5">
            <p className="text-xs font-bold text-[#0E3B40] break-all">{shareUrl}</p>
            <div className="flex gap-2">
              <button type="button" onClick={copyLink} className="flex-1 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#0E3B40] flex items-center justify-center gap-1.5 btn-press">
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank" rel="noreferrer"
                className="flex-1 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#0E3B40] flex items-center justify-center gap-1.5 btn-press"
              >
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </a>
              <button
                type="button"
                onClick={async () => {
                  if (navigator.share) {
                    try { await navigator.share({ text: shareText, url: shareUrl }); } catch { /* dismissed */ }
                  } else await copyLink();
                }}
                className="flex-1 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold text-[#0E3B40] flex items-center justify-center gap-1.5 btn-press"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>
            </div>
            {profile.is_public && (
              <button
                type="button"
                onClick={() => navigateTo('public_artisan_profile', {
                  path: `/artisan/${profile.slug}`,
                  routeParams: { slug: profile.slug },
                })}
                className="text-xs font-bold text-[#147A84] underline"
              >
                Preview your public profile
              </button>
            )}
          </div>
        </section>

        <section className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs space-y-4">
          <h2 className="text-sm font-bold text-[#0E3B40]">Profile details</h2>
          <label className="block space-y-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">About you</span>
            <textarea
              value={bio} onChange={(e) => setBio(e.target.value)} rows={4} maxLength={2000}
              placeholder="Your experience, specialties, and how you work. Phone numbers and emails are hidden automatically — clients contact you in the app."
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Service areas (comma separated)</span>
            <input
              value={areas} onChange={(e) => setAreas(e.target.value)}
              placeholder="Life Camp, Gwarinpa, Jahi"
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
            />
            <span className="block text-[11px] text-slate-500">Areas only — your exact address is never shown.</span>
          </label>
          <button
            type="button" onClick={saveDetails} disabled={saving}
            className="w-full py-3 rounded-2xl bg-[#147A84] text-white text-sm font-bold btn-press disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save details'}
          </button>

          <div className="border-t border-slate-100 pt-4 space-y-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Profile link</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-500 font-semibold">/artisan/</span>
              <input
                value={slug} onChange={(e) => setSlug(e.target.value)}
                className="flex-1 p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
              />
              <button
                type="button" onClick={saveSlug} disabled={saving}
                className="px-4 py-3 rounded-2xl border border-[#147A84] text-[#147A84] text-xs font-bold btn-press disabled:opacity-50"
              >
                Change
              </button>
            </div>
            <span className="block text-[11px] text-slate-500">
              Lowercase letters, numbers and hyphens. Your old link keeps working as a redirect.
            </span>
          </div>
        </section>

        <section className="bg-white rounded-3xl border border-slate-200/80 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0E3B40]">Work photos</h2>
            <span className="text-xs font-bold text-slate-500">
              {profile.portfolio.length}/{profile.portfolio_max}
            </span>
          </div>
          {profile.portfolio.length ? (
            <div className="grid grid-cols-3 gap-2">
              {profile.portfolio.map((photo, index) => (
                <div key={`${photo.url}-${index}`} className="relative">
                  <img loading="lazy" decoding="async"
                    src={resolveApiUrl(photo.url)}
                    alt={`Work photo ${index + 1}`}
                    className="w-full aspect-square object-cover rounded-2xl border border-slate-200/80"
                  />
                  <div className="absolute bottom-1 inset-x-1 flex justify-between">
                    <span className="flex gap-1">
                      <button type="button" aria-label="Move earlier" onClick={() => movePhoto(index, -1)} disabled={index === 0} className="p-1.5 rounded-lg bg-white/90 text-[#0E3B40] btn-press disabled:opacity-40">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" aria-label="Move later" onClick={() => movePhoto(index, 1)} disabled={index === profile.portfolio.length - 1} className="p-1.5 rounded-lg bg-white/90 text-[#0E3B40] btn-press disabled:opacity-40">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </span>
                    <button type="button" aria-label="Delete photo" onClick={() => deletePhoto(index)} className="p-1.5 rounded-lg bg-white/90 text-red-600 btn-press">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              No work photos yet. Profiles with photos of finished work get hired more.
            </p>
          )}
          <input
            ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp"
            onChange={onUpload} className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading || profile.portfolio.length >= profile.portfolio_max}
            className="w-full py-3 rounded-2xl border border-dashed border-[#147A84] text-[#147A84] text-sm font-bold btn-press disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <ImagePlus className="w-4 h-4" />
            {uploading ? 'Uploading…' : profile.portfolio.length >= profile.portfolio_max
              ? `Portfolio full (max ${profile.portfolio_max})` : 'Add work photo'}
          </button>
        </section>
      </main>
    </div>
  );
}
