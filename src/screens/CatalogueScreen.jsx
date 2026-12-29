import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, Check, Clock, MapPin, Minus, Plus, RefreshCw, Search, ShieldCheck, Tag, X,
} from 'lucide-react';
import { Header } from '../components/Header';
import { ScheduleFields, schedulePayload } from '../components/ScheduleFields';
import { OrgBookingPicker, orgPickerInitial } from '../components/OrgBookingPicker';
import { DemoBadge } from '../components/DemoBadge';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo, NIGERIAN_CITIES } from '../services';

const PLATFORM_FEE_KOBO = 50000;

function durationLabel(minutes) {
  const m = Number(minutes || 0);
  if (m < 60) return `${m} mins`;
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${hours} hr ${rest} mins` : `${hours} hr${hours > 1 ? 's' : ''}`;
}

function statusLabel(job) {
  if (job.catalogue_status === 'open') return 'Waiting for an artisan to accept';
  if (job.catalogue_status === 'expired') return 'Expired, nobody accepted in time';
  if (job.catalogue_status === 'accepted') {
    return ['held', 'disbursed_partial'].includes(String(job.escrow_status || '').toLowerCase())
      ? 'Accepted, payment held in escrow'
      : 'Accepted, pay through escrow to confirm';
  }
  if (job.catalogue_status === 'converted') return 'Converted to an open job';
  if (job.catalogue_status === 'cancelled') return 'Cancelled';
  return job.status;
}

export function CatalogueScreen({ initialSlug } = {}) {
  const { navigateTo, currentUser, showToast, t, routeParams } = useApp();
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState('');
  const [trade, setTrade] = useState('All');
  const [sort, setSort] = useState('sort_order');
  const [selected, setSelected] = useState(null);
  const [quantities, setQuantities] = useState({});
  const [address, setAddress] = useState('');
  const [city, setCity] = useState(() => currentUser?.location?.city || '');
  const [notes, setNotes] = useState('');
  const [schedule, setSchedule] = useState({ mode: 'asap', scheduledFor: '', durationMinutes: 120 });
  const [orgBooking, setOrgBooking] = useState(() => orgPickerInitial(routeParams));
  const [booking, setBooking] = useState(false);
  const [myBookings, setMyBookings] = useState([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [bookingsError, setBookingsError] = useState('');
  const [allTrades, setAllTrades] = useState(['All']);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await ApiService.getCatalogue({
        trade: trade !== 'All' ? trade : undefined,
        search: debouncedSearch.trim() || undefined,
        sort,
      });
      setServices(Array.isArray(list) ? list : []);
      if (trade === 'All' && !debouncedSearch.trim()) {
        setAllTrades(['All', ...new Set((Array.isArray(list) ? list : []).map((s) => s.trade).filter(Boolean))]);
      }
    } catch (err) {
      setLoadError(err?.message || 'Services could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [trade, debouncedSearch, sort]);

  const loadMyBookings = useCallback(async () => {
    if (!currentUser || currentUser.role === 'artisan') return;
    setBookingsLoading(true);
    setBookingsError('');
    try {
      const jobs = await ApiService.getJobs();
      setMyBookings((Array.isArray(jobs) ? jobs : [])
        .filter((j) => j.mode === 'catalogue' || j.catalogue_service_id));
    } catch (err) {
      setBookingsError(err?.message || 'Your bookings could not be loaded.');
    } finally {
      setBookingsLoading(false);
    }
  }, [currentUser]);

  useEffect(() => { void load(); }, [load]);

  // Deep link /catalogue/:slug (from SEO pages and public profiles):
  // open that service's booking sheet directly.
  useEffect(() => {
    if (!initialSlug) return;
    let cancelled = false;
    ApiService.getCatalogueService(initialSlug)
      .then((service) => { if (!cancelled && service) openService(service); })
      .catch(() => { /* inactive/unknown service: browse list stays */ });
    return () => { cancelled = true; };
  }, [initialSlug]);
  useEffect(() => { void loadMyBookings(); }, [loadMyBookings]);

  const trades = allTrades;

  const openService = (service) => {
    setSelected(service);
    setQuantities({});
    setCity(currentUser?.location?.city || '');
    setAddress(currentUser?.location?.area || '');
    setSchedule({ mode: 'asap', scheduledFor: '', durationMinutes: service.duration_minutes || 120 });
  };

  const selectedAddOns = useMemo(() => {
    if (!selected) return [];
    return (selected.add_ons || [])
      .map((a) => ({ ...a, quantity: quantities[a.id] || 0 }))
      .filter((a) => a.quantity > 0);
  }, [selected, quantities]);

  const addOnsKobo = selectedAddOns.reduce(
    (sum, a) => sum + Number(a.price_delta_kobo || 0) * a.quantity, 0,
  );
  const totalKobo = selected ? Number(selected.base_price_kobo || 0) + addOnsKobo : 0;

  const setQuantity = (addOn, next) => {
    const max = addOn.allow_quantity === false ? 1 : 20;
    setQuantities((prev) => ({
      ...prev,
      [addOn.id]: Math.max(0, Math.min(max, next)),
    }));
  };

  const handleBook = async () => {
    if (!currentUser) {
      showToast('Sign in to book this service.', 'info');
      navigateTo('login');
      return;
    }
    if (orgBooking?.org_id && !orgBooking.property_id) {
      showToast('Select the property this booking is for, or book as personal.', 'error');
      return;
    }
    if (!orgBooking?.org_id && !address.trim()) {
      showToast('Enter the address/area where the work will be done.', 'error');
      return;
    }
    if (!orgBooking?.org_id && !city.trim()) {
      showToast(t('location.locationRequired'), 'error');
      return;
    }
    if (!orgBooking?.org_id && selected.cities_served?.length > 0
      && !selected.cities_served.some((c) => c.toLowerCase() === city.trim().toLowerCase())) {
      showToast(t('location.catalogueNotInCity', { city: city.trim(), cities: selected.cities_served.join(', ') }), 'error');
      return;
    }
    if (schedule.mode === 'scheduled' && !schedule.scheduledFor) {
      showToast('Pick a date and time, or choose as soon as possible.', 'error');
      return;
    }
    setBooking(true);
    try {
      // Booking attribution when the client arrived from an artisan's
      // public profile (set by PublicArtisanProfileScreen).
      let attribution = {};
      try {
        const raw = window.sessionStorage.getItem('artiva_profile_attribution');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.slug) {
            attribution = {
              source: 'public_profile',
              source_artisan_id: parsed.artisanId,
              source_artisan_slug: parsed.slug,
            };
          }
          window.sessionStorage.removeItem('artiva_profile_attribution');
        }
      } catch { /* attribution is best-effort */ }
      const result = await ApiService.bookCatalogueService(selected.id, {
        ...attribution,
        ...(orgBooking?.org_id
          ? { org_id: orgBooking.org_id, property_id: orgBooking.property_id }
          : { location: address.trim(), ...(city ? { city } : {}) }),
        notes: notes.trim() || undefined,
        selected_add_ons: selectedAddOns.map((a) => ({ id: a.id, quantity: a.quantity })),
        ...schedulePayload(schedule),
      });
      if (result.approval_required) {
        showToast(result.message || 'Approval requested. No job has been created yet.', 'info');
        setSelected(null);
        navigateTo('organizations');
        return;
      }
      showToast(result.demo_auto_accepted
        ? t('demo.autoAccepted')
        : (result.message || 'Booked at the fixed price.'), 'success');
      setSelected(null);
      setAddress('');
      setNotes('');
      await loadMyBookings();
    } catch (err) {
      showToast(err?.message || 'Booking failed. Please try again.', 'error');
    } finally {
      setBooking(false);
    }
  };

  const handleClose = async (job, action) => {
    try {
      const result = await ApiService.closeCatalogueBooking(job.job_id, action);
      showToast(result.message || 'Done.', 'success');
      if (action === 'convert') {
        navigateTo('match_list', { job: result.job || job });
        return;
      }
      await loadMyBookings();
    } catch (err) {
      showToast(err?.message || 'That could not be done.', 'error');
    }
  };

  const payNow = (job) => {
    navigateTo('checkout', {
      job,
      artisan: { uid: job.artisan_id, match_status: 'accepted' },
      matchId: `${job.job_id}_${job.artisan_id}`,
    });
  };

  if (selected) {
    return (
      <div className="min-h-screen bg-[#F4F8F8] pb-24">
        <Header title={t('catalogue.title')} backTo="catalogue" />
        <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5 list-stagger">
          <button type="button" onClick={() => setSelected(null)} className="flex items-center gap-1 text-xs font-bold text-[#147A84]">
            <ArrowLeft className="w-4 h-4" /> All services
          </button>
          <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-3">
            {selected.image_url && (
              <img loading="lazy" decoding="async" src={selected.image_url} alt={selected.title || 'Service image'} className="w-full h-44 object-cover rounded-2xl" />
            )}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#147A84]">
                {selected.category} · {selected.trade}
              </p>
              <h1 className="text-xl font-extrabold text-[#0E3B40]">{selected.title}</h1>
              <p className="text-sm text-slate-600 mt-1">{selected.description}</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
              <span className="px-2.5 py-1 bg-[#E8F5F6] rounded-full flex items-center gap-1">
                <Tag className="w-3.5 h-3.5" /> {formatKobo(selected.base_price_kobo)} fixed
              </span>
              <span className="px-2.5 py-1 bg-slate-100 rounded-full flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" /> About {durationLabel(selected.duration_minutes)}
              </span>
              {selected.cities_served?.length > 0 && (
                <span className="px-2.5 py-1 bg-slate-100 rounded-full flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {selected.cities_served.join(', ')}
                </span>
              )}
            </div>
            {selected.inclusions?.length > 0 && (
              <div>
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0E3B40]">{t('catalogue.includes')}</h2>
                <ul className="mt-1.5 space-y-1">
                  {selected.inclusions.map((item) => (
                    <li key={item} className="flex gap-2 text-sm text-slate-600">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /> {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {selected.exclusions?.length > 0 && (
              <div>
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0E3B40]">{t('catalogue.excludes')}</h2>
                <ul className="mt-1.5 space-y-1">
                  {selected.exclusions.map((item) => (
                    <li key={item} className="flex gap-2 text-sm text-slate-600">
                      <X className="w-4 h-4 text-red-400 shrink-0 mt-0.5" /> {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-slate-600 flex gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#147A84] shrink-0" />
              The price is fixed for the scope above and held in escrow once an artisan accepts.
              Extra work or materials are agreed separately through a proforma, never renegotiated in chat.
            </p>
          </section>

          {selected.add_ons?.length > 0 && (
            <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-3">
              <h2 className="font-bold text-[#0E3B40] text-sm">{t('catalogue.addOns')}</h2>
              {selected.add_ons.map((addOn) => {
                const qty = quantities[addOn.id] || 0;
                return (
                  <div key={addOn.id} className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0E3B40]">{addOn.label}</p>
                      {addOn.description && <p className="text-xs text-slate-600">{addOn.description}</p>}
                      <p className="text-xs text-slate-600">
                        {addOn.price_delta_kobo >= 0 ? '+' : '−'}{formatKobo(Math.abs(addOn.price_delta_kobo))}
                        {addOn.allow_quantity !== false ? ' each' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button type="button" aria-label={`Remove ${addOn.label}`}
                        onClick={() => setQuantity(addOn, qty - 1)}
                        className="w-8 h-8 rounded-full border border-slate-200 flex items-center justify-center disabled:opacity-40"
                        disabled={qty === 0}>
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-5 text-center text-sm font-bold">{qty}</span>
                      <button type="button" aria-label={`Add ${addOn.label}`}
                        onClick={() => setQuantity(addOn, qty + 1)}
                        className="w-8 h-8 rounded-full bg-[#147A84] text-white flex items-center justify-center disabled:opacity-40"
                        disabled={addOn.allow_quantity === false && qty >= 1}>
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          <section className="bg-white p-5 rounded-3xl border border-slate-200 space-y-4 list-stagger">
            <h2 className="font-bold text-[#0E3B40] text-sm">Booking details</h2>
            <OrgBookingPicker value={orgBooking} onChange={setOrgBooking} />
            {!orgBooking?.org_id && (<>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-widest">{t('catalogue.address')}</span>
              <input value={address} onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g. 12 Example Street"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden" />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-widest">{t('location.city')} *</span>
              <input value={city} onChange={(e) => setCity(e.target.value)} list="catalogue-cities"
                placeholder={t('location.cityPlaceholder')} maxLength={80}
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden" />
              <datalist id="catalogue-cities">{NIGERIAN_CITIES.map((c) => <option key={c} value={c} />)}</datalist>
              {selected.cities_served?.length > 0 && (
                <span className="block text-xs text-slate-600">
                  {city.trim() && !selected.cities_served.some((c) => c.toLowerCase() === city.trim().toLowerCase())
                    ? t('location.catalogueNotInCity', { city: city.trim(), cities: selected.cities_served.join(', ') })
                    : t('location.catalogueAvailableIn', { cities: selected.cities_served.join(', ') })}
                </span>
              )}
            </label>
            </>)}
            <ScheduleFields value={schedule} onChange={setSchedule} />
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-widest">Notes for the artisan (optional)</span>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3}
                placeholder="Gate colour, parking, access details…"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden" />
            </label>
            <div className="space-y-1 text-sm border-t border-slate-100 pt-3">
              <div className="flex justify-between text-slate-600">
                <span>{selected.title}</span><span>{formatKobo(selected.base_price_kobo)}</span>
              </div>
              {selectedAddOns.map((a) => (
                <div key={a.id} className="flex justify-between text-slate-600">
                  <span>{a.label}{a.quantity > 1 ? ` × ${a.quantity}` : ''}</span>
                  <span>{formatKobo(a.price_delta_kobo * a.quantity)}</span>
                </div>
              ))}
              <div className="flex justify-between text-slate-600">
                <span>{t('catalogue.platformFee')}</span><span>{formatKobo(PLATFORM_FEE_KOBO)}</span>
              </div>
              <div className="flex justify-between font-extrabold text-[#0E3B40] pt-1">
                <span>{t('catalogue.total')}</span><span>{formatKobo(totalKobo + PLATFORM_FEE_KOBO)}</span>
              </div>
              <p className="text-xs text-slate-600">
                No payment now. Eligible artisans are invited and the first to accept gets the job;
                you then pay through escrow (promo codes and wallet credit apply at checkout).
              </p>
            </div>
            <button type="button" onClick={handleBook} disabled={booking}
              className="min-h-[44px] w-full py-3.5 bg-[#147A84] text-white font-extrabold text-sm rounded-2xl disabled:opacity-50">
              {booking ? 'Booking…' : currentUser ? `Book for ${formatKobo(totalKobo + PLATFORM_FEE_KOBO)}` : 'Sign in to book'}
            </button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-24">
      <Header title={t('catalogue.title')} backTo={currentUser ? 'client_dash' : 'home'} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-6 space-y-5 list-stagger">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0E3B40]">{t('catalogue.title')}</h1>
          <p className="text-sm text-slate-600 mt-1">
            Known price up front, payment held in escrow, first available verified artisan accepts.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <label className="flex-1 flex items-center gap-2 bg-white border border-slate-300 rounded-xl px-3 min-h-[48px] focus-within:border-[#147A84] focus-within:ring-4 focus-within:ring-[#147A84]/10">
            <Search className="w-4 h-4 text-slate-600" />
            <input value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder={t('catalogue.searchPlaceholder')}
              className="w-full py-3 text-sm font-semibold text-[#0E3B40] focus:outline-hidden bg-transparent" />
          </label>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort services"
            className="input-field sm:w-52 cursor-pointer">
            <option value="sort_order">Featured</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
            <option value="duration">Shortest first</option>
          </select>
        </div>

        {trades.length > 1 && (
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            {trades.map((t) => (
              <button key={t} type="button" onClick={() => setTrade(t)}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-[13px] font-bold whitespace-nowrap btn-press ${
                  trade === t ? 'bg-[#147A84] text-white' : 'bg-white text-slate-700 border border-slate-200'
                }`}>
                {t}
              </button>
            ))}
          </div>
        )}

        {loading && services.length === 0 ? (
          <div className="space-y-3" role="status" aria-label="Loading services">
            <p className="text-sm font-medium text-slate-600">Loading services…</p>
            {[1, 2, 3].map((i) => (
              <div key={i} className="card-surface p-4 space-y-3" aria-hidden="true">
                <div className="h-4 w-1/3 rounded skeleton-shimmer" />
                <div className="h-5 w-2/3 rounded skeleton-shimmer" />
                <div className="h-3 w-full rounded skeleton-shimmer" />
                <div className="h-3 w-1/2 rounded skeleton-shimmer" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div role="alert" className="card-surface p-8 border-red-200 text-center space-y-3">
            <p className="font-bold text-[#0E3B40]">Couldn&apos;t load services</p>
            <p className="text-xs text-slate-600">{loadError}</p>
            <button type="button" onClick={load} className="btn-primary">
              Try again
            </button>
          </div>
        ) : services.length === 0 ? (
          <div className="card-surface p-8 text-center space-y-3">
            <Tag className="w-10 h-10 text-slate-300 mx-auto" />
            <h2 className="font-bold text-[#0E3B40]">{t('catalogue.noServices')}</h2>
            <p className="text-xs text-slate-600">
              {search || trade !== 'All'
                ? 'Nothing matches that search yet. Try a different term, or post a job and artisans will come to you.'
                : 'Fixed-price services are being prepared. In the meantime, post a job and get matched or collect quotes.'}
            </p>
            <button type="button" onClick={() => navigateTo(currentUser ? 'post_job' : 'signup')}
              className="btn-primary">
              {currentUser ? 'Post a job instead' : 'Sign up to post a job'}
            </button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <button key={service.id} type="button" onClick={() => openService(service)}
                className="card-surface w-full h-full p-5 text-left space-y-2.5 hover:border-[#147A84] transition-all card-lift">
                {service.image_url && (
                  <img loading="lazy" decoding="async" src={service.image_url} alt={service.title || 'Service image'} className="w-full h-32 object-cover rounded-2xl" />
                )}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#147A84]">
                      {service.category} · {service.trade}
                    </p>
                    <h2 className="font-extrabold text-[#0E3B40]">{service.title}</h2>
                  </div>
                  <span className="font-extrabold text-[#147A84] whitespace-nowrap">
                    {formatKobo(service.base_price_kobo)}
                  </span>
                </div>
                <p className="text-[13px] leading-relaxed text-slate-600 line-clamp-2">{service.description}</p>
                <div className="flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
                  <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {durationLabel(service.duration_minutes)}</span>
                  {service.cities_served?.length > 0 && (
                    <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {service.cities_served.join(', ')}</span>
                  )}
                  {service.inclusions?.length > 0 && <span>{service.inclusions.length} inclusions</span>}
                </div>
              </button>
            ))}
          </div>
        )}

        {currentUser && currentUser.role !== 'artisan' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-[#0E3B40] text-sm">{t('dashboard.catalogueJobs')}</h2>
              <button type="button" onClick={loadMyBookings} aria-label="Refresh bookings"
                className="min-h-[44px] p-2 text-[#147A84]">
                <RefreshCw className={`w-4 h-4 ${bookingsLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
            {bookingsLoading ? (
              <p className="text-sm text-slate-600 bg-white p-4 rounded-2xl border border-slate-200" role="status">Loading your bookings…</p>
            ) : bookingsError ? (
              <div role="alert" className="bg-white p-4 rounded-2xl border border-red-200 text-center space-y-2">
                <p className="text-sm font-bold text-red-700">{bookingsError}</p>
                <button type="button" onClick={() => loadMyBookings()} className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-xl btn-press">Try again</button>
              </div>
            ) : myBookings.length === 0 ? (
              <p className="text-sm text-slate-600 bg-white p-4 rounded-2xl border border-slate-200">
                No fixed-price bookings yet. Book one above and it will appear here.
              </p>
            ) : myBookings.map((job) => (
              <div key={job.job_id} className="bg-white p-4 rounded-3xl border border-slate-200 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-[#0E3B40] flex items-center gap-1.5">
                      {job.title}
                      <DemoBadge show={job.demo_artisan === true} />
                    </p>
                    <p className="text-xs text-slate-600">{statusLabel(job)}</p>
                    {job.scheduled_for && (
                      <p className="text-xs text-slate-600">
                        {new Date(job.scheduled_for).toLocaleString('en-NG', { timeZone: 'Africa/Lagos' })} (Africa/Lagos)
                      </p>
                    )}
                  </div>
                  <span className="font-extrabold text-[#147A84] whitespace-nowrap">
                    {formatKobo(Math.round(Number(job.budget || 0) * 100))}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {job.catalogue_status === 'accepted'
                    && !['held', 'disbursed_partial', 'released'].includes(String(job.escrow_status || '').toLowerCase()) && (
                    <button type="button" onClick={() => payNow(job)}
                      className="px-3.5 py-2 bg-[#147A84] text-white text-xs font-bold rounded-xl">
                      Pay through escrow
                    </button>
                  )}
                  {job.catalogue_status === 'accepted' && (
                    <button type="button" onClick={() => navigateTo('chat_screen', { job })}
                      className="px-3.5 py-2 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl">
                      Message artisan
                    </button>
                  )}
                  {['open', 'expired'].includes(job.catalogue_status) && (
                    <>
                      <button type="button" onClick={() => handleClose(job, 'convert')}
                        className="px-3.5 py-2 bg-[#E8F5F6] text-[#147A84] text-xs font-bold rounded-xl">
                        Convert to open job
                      </button>
                      <button type="button" onClick={() => handleClose(job, 'cancel')}
                        className="px-3.5 py-2 bg-red-50 text-red-700 text-xs font-bold rounded-xl">
                        Cancel booking
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
