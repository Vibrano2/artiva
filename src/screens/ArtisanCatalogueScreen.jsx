import React, { useCallback, useEffect, useState } from 'react';
import { Check, Clock, MapPin, RefreshCw, Tag, X } from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';

export function ArtisanCatalogueScreen() {
  const { navigateTo, showToast, t } = useApp();
  const [preferences, setPreferences] = useState(null);
  const [services, setServices] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [prefs, list, inbox] = await Promise.all([
        ApiService.getCataloguePreferences(),
        ApiService.getCatalogue(),
        ApiService.getCatalogueInbox(),
      ]);
      setPreferences(prefs);
      setServices(Array.isArray(list) ? list : []);
      setInvitations(Array.isArray(inbox) ? inbox : []);
    } catch (err) {
      setLoadError(err?.message || 'Catalogue bookings could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const toggleOptIn = async () => {
    if (!preferences) return;
    setBusy('opt-in');
    try {
      const result = await ApiService.updateCataloguePreferences({ opt_in: !preferences.opt_in });
      setPreferences(result.preferences);
      showToast(result.message || 'Preferences saved.', 'success');
    } catch (err) {
      showToast(err?.message || 'Preferences could not be saved.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleServiceOptOut = async (serviceId) => {
    if (!preferences) return;
    const current = new Set(preferences.opt_out_service_ids || []);
    if (current.has(serviceId)) current.delete(serviceId);
    else current.add(serviceId);
    setBusy(serviceId);
    try {
      const result = await ApiService.updateCataloguePreferences({
        opt_out_service_ids: [...current],
      });
      setPreferences(result.preferences);
    } catch (err) {
      showToast(err?.message || 'Preferences could not be saved.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const respond = async (invitation, action) => {
    setBusy(invitation.invite_id);
    try {
      if (action === 'accept') {
        const result = await ApiService.acceptCatalogueBooking(invitation.job_id);
        showToast(result.message || 'Booking accepted.', 'success');
        navigateTo('chat_screen', { job: result.job });
        return;
      }
      await ApiService.declineCatalogueBooking(invitation.job_id);
      showToast('Invitation declined.', 'info');
      await load();
    } catch (err) {
      showToast(err?.message || 'That could not be done.', 'error');
      await load();
    } finally {
      setBusy(null);
    }
  };

  const openInvites = invitations.filter((i) => i.status === 'invited' && i.catalogue_status === 'open');
  const pastInvites = invitations.filter((i) => !(i.status === 'invited' && i.catalogue_status === 'open'));

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-24">
      <Header title={t('dashboard.catalogueJobs')} backTo="artisan_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4">
        {loading ? (
          <div className="space-y-3" aria-label="Loading">
            {[1, 2].map((i) => <div key={i} className="h-28 bg-white rounded-3xl border border-slate-200 animate-pulse" />)}
          </div>
        ) : loadError ? (
          <div role="alert" className="bg-white p-8 rounded-3xl border border-red-200 text-center space-y-3">
            <p className="font-bold text-[#0E3B40]">Couldn&apos;t load catalogue bookings</p>
            <p className="text-xs text-slate-600">{loadError}</p>
            <button type="button" onClick={load} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl">
              Try again
            </button>
          </div>
        ) : (
          <>
            <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 className="font-extrabold text-[#0E3B40] flex items-center gap-2">
                    <Tag className="w-5 h-5 text-[#147A84]" /> Fixed-price catalogue work
                  </h1>
                  <p className="text-xs text-slate-600 mt-1">
                    Clients book services at a set price. If you opt in, you are invited to bookings
                    in your trade and city, the first artisan to accept gets the job at that price,
                    paid through escrow. Extra work or materials go through a proforma.
                  </p>
                </div>
                <button type="button" role="switch" aria-checked={Boolean(preferences?.opt_in)}
                  aria-label="Receive fixed-price catalogue bookings"
                  onClick={toggleOptIn} disabled={busy === 'opt-in'}
                  className={`min-h-[44px] shrink-0 w-12 h-7 rounded-full p-1 transition-colors disabled:opacity-50 ${
                    preferences?.opt_in ? 'bg-[#147A84]' : 'bg-slate-300'
                  }`}>
                  <span className={`block w-5 h-5 bg-white rounded-full transition-transform ${
                    preferences?.opt_in ? 'translate-x-5' : ''
                  }`} />
                </button>
              </div>
              <p className="text-xs font-bold text-[#0E3B40]">
                {preferences?.opt_in
                  ? 'You are receiving catalogue invitations.'
                  : 'Catalogue invitations are off, you will not be invited until you opt in.'}
              </p>
              {preferences?.opt_in && services.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0E3B40]">
                    Services you accept
                  </h2>
                  {services.map((service) => {
                    const optedOut = (preferences.opt_out_service_ids || []).includes(service.id);
                    return (
                      <label key={service.id} className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0">
                          <span className="block font-semibold text-[#0E3B40] truncate">{service.title}</span>
                          <span className="block text-xs text-slate-600">
                            {service.trade} · {formatKobo(service.base_price_kobo)}
                          </span>
                        </span>
                        <input type="checkbox" checked={!optedOut} disabled={busy === service.id}
                          onChange={() => toggleServiceOptOut(service.id)}
                          aria-label={`Accept ${service.title} bookings`}
                          className="w-5 h-5 accent-[#147A84] shrink-0" />
                      </label>
                    );
                  })}
                </div>
              )}
              {preferences?.opt_in && services.length === 0 && (
                <p className="text-xs text-slate-600">
                  No fixed-price services are live yet. You will be invited as soon as one in your trade opens.
                </p>
              )}
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-[#0E3B40] text-sm">
                  Invitations {openInvites.length > 0 && `(${openInvites.length} open)`}
                </h2>
                <button type="button" onClick={load} aria-label="Refresh invitations" className="min-h-[44px] p-2 text-[#147A84]">
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
              {openInvites.length === 0 ? (
                <p className="text-xs text-slate-600 bg-white p-4 rounded-2xl border border-slate-200">
                  {preferences?.opt_in
                    ? 'No open catalogue invitations right now. New bookings in your trade will appear here.'
                    : 'Opt in above to start receiving fixed-price invitations.'}
                </p>
              ) : openInvites.map((invitation) => {
                const job = invitation.job || {};
                const snapshot = job.catalogue_snapshot || {};
                return (
                  <div key={invitation.invite_id} className="bg-white p-4 rounded-3xl border border-slate-200 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-[#0E3B40]">{snapshot.title || job.title}</p>
                        <p className="text-xs text-slate-600 line-clamp-2">{job.description}</p>
                      </div>
                      <span className="font-extrabold text-[#147A84] whitespace-nowrap">
                        {formatKobo(snapshot.totalPriceKobo ?? Math.round(Number(job.budget || 0) * 100))}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {typeof job.location === 'string' ? job.location : (job.location?.address || job.catalogue_city || 'Location in chat')}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {job.scheduled_for
                          ? new Date(job.scheduled_for).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })
                          : 'As soon as possible'}
                      </span>
                      {invitation.accept_deadline && (
                        <span>Accept by {new Date(invitation.accept_deadline).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })}</span>
                      )}
                    </div>
                    {snapshot.addOns?.length > 0 && (
                      <p className="text-xs text-slate-600">
                        Includes: {snapshot.addOns.map((a) => `${a.label}${a.quantity > 1 ? ` × ${a.quantity}` : ''}`).join(', ')}
                      </p>
                    )}
                    <div className="flex gap-2">
                      <button type="button" disabled={busy === invitation.invite_id}
                        onClick={() => respond(invitation, 'accept')}
                        className="flex-1 py-2.5 bg-[#147A84] text-white text-xs font-extrabold rounded-xl disabled:opacity-50 flex items-center justify-center gap-1">
                        <Check className="w-4 h-4" /> Accept at fixed price
                      </button>
                      <button type="button" disabled={busy === invitation.invite_id}
                        onClick={() => respond(invitation, 'decline')}
                        className="px-4 py-2.5 bg-slate-100 text-slate-700 text-xs font-bold rounded-xl disabled:opacity-50 flex items-center gap-1">
                        <X className="w-4 h-4" /> Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>

            {pastInvites.length > 0 && (
              <section className="space-y-2">
                <h2 className="font-bold text-[#0E3B40] text-sm">Past invitations</h2>
                {pastInvites.slice(0, 10).map((invitation) => (
                  <div key={invitation.invite_id}
                    className="bg-white p-3.5 rounded-2xl border border-slate-200 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0E3B40] truncate">
                        {invitation.job?.catalogue_snapshot?.title || invitation.job?.title}
                      </p>
                      <p className="text-xs text-slate-600 capitalize">
                        {invitation.status === 'filled' ? 'Taken by another artisan' : invitation.status}
                      </p>
                    </div>
                    {invitation.status === 'accepted' && (
                      <button type="button"
                        onClick={() => navigateTo('chat_screen', { job: invitation.job })}
                        className="px-3 py-1.5 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl shrink-0">
                        Open chat
                      </button>
                    )}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
