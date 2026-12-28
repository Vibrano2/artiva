import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3, Crown, Eye, Inbox, Percent, TrendingUp,
} from 'lucide-react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '-'
    : d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

const STATUS_COPY = {
  active: 'Active',
  past_due: 'Past due, grace period',
  cancelled: 'Cancels at period end',
  expired: 'Expired, back on Free',
  revoked: 'Ended by Artiva, back on Free',
  none: 'Free plan',
};

/**
 * Artiva Pro for artisans. When Pro is not configured yet (price not set
 * by the owner, or payments not configured) this screen says so plainly
 * and offers no subscribe button, no placeholder price is ever shown.
 */
export function ArtisanProScreen() {
  const { showToast } = useApp();
  const [state, setState] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await ApiService.getProState();
      setState(data);
      if (data?.subscription?.entitled) {
        const stats = await ApiService.getProProfileAnalytics().catch(() => null);
        setAnalytics(stats);
      } else {
        setAnalytics(null);
      }
    } catch (err) {
      setError(err?.message || 'Artiva Pro could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const subscribe = async () => {
    setBusy(true);
    try {
      const checkout = await ApiService.startProCheckout();
      if (checkout.authorization_url) {
        window.location.assign(checkout.authorization_url);
        return;
      }
      showToast('Checkout could not be started. Please try again.', 'error');
    } catch (err) {
      showToast(err?.message || 'Checkout could not be started.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      await ApiService.cancelPro();
      showToast('Artiva Pro will end at the period end. Benefits continue until then.', 'success');
      await load();
    } catch (err) {
      showToast(err?.message || 'Cancellation failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const sub = state?.subscription;
  const entitled = Boolean(sub?.entitled);
  const benefits = state?.benefits;

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Artiva Pro" backTo="artisan_dash" />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-5 space-y-5">
        <section className="bg-slate-900 text-white p-6 rounded-3xl">
          <div className="flex items-center gap-2">
            <Crown className="w-6 h-6 text-amber-400" />
            <h1 className="text-xl font-bold">Artiva Pro</h1>
          </div>
          <p className="text-xs text-slate-300 mt-2 leading-relaxed">
            Lower commission, better ranking, extra invite slots and detailed
            profile analytics for artisans. Free stays free, Pro is optional,
            and downgrading never deletes your profile, jobs or history.
          </p>
          {loading ? (
            <p className="text-xs text-slate-300 mt-4">Loading your plan…</p>
          ) : sub ? (
            <div className="mt-4 bg-white/10 rounded-2xl p-4 text-sm space-y-1">
              <p className="font-bold">
                {entitled ? 'You are on Artiva Pro' : 'You are on the Free plan'}
                {sub.comped && entitled ? ' (granted by Artiva)' : ''}
              </p>
              <p className="text-xs text-slate-300">
                Status: {STATUS_COPY[sub.status] || sub.status}
                {sub.entitled_until ? ` · benefits until ${formatDate(sub.entitled_until)}` : ''}
                {sub.current_period_end && sub.status !== 'none'
                  ? ` · period ends ${formatDate(sub.current_period_end)}` : ''}
              </p>
              {sub.status === 'past_due' && (
                <p className="text-xs text-amber-300">
                  Renewal payment is past due. Benefits continue through the
                  grace period{sub.grace_ends_at ? ` until ${formatDate(sub.grace_ends_at)}` : ''}.
                </p>
              )}
            </div>
          ) : null}
        </section>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-900 rounded-2xl p-4 text-sm">
            {error}
            <button type="button" onClick={() => void load()} className="ml-2 font-bold underline">
              Retry
            </button>
          </div>
        )}

        {loading ? <SkeletonLoader type="metrics" /> : state && (
          <>
            <section className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
              <h2 className="font-bold text-[#0E3B40]">Pro benefits</h2>
              <ul className="space-y-3 text-sm text-slate-700">
                <li className="flex gap-2.5">
                  <Percent className="w-4 h-4 text-[#147A84] mt-0.5 shrink-0" />
                  <span>
                    Commission {benefits.free_commission_percent}% →{' '}
                    <strong>{benefits.commission_percent}%</strong> on jobs whose
                    payment is confirmed while Pro is active. The rate is frozen
                    per job at payment confirmation, so it never changes on held
                    or settled jobs.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <TrendingUp className="w-4 h-4 text-[#147A84] mt-0.5 shrink-0" />
                  <span>
                    Ranking boost in matching, quote invites and fixed-price
                    booking invites. It only reorders eligible artisans, it
                    never overrides verification or availability.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <Inbox className="w-4 h-4 text-[#147A84] mt-0.5 shrink-0" />
                  <span>
                    Up to {benefits.extra_invites} extra invite slots beyond the
                    usual cap in quote rounds and fixed-price bookings, reserved
                    for Pro artisans.
                  </span>
                </li>
                <li className="flex gap-2.5">
                  <BarChart3 className="w-4 h-4 text-[#147A84] mt-0.5 shrink-0" />
                  <span>
                    Detailed profile analytics: views, bookings and conversion
                    for your own profile, plus a Pro chip on your cards and
                    public profile while subscribed.
                  </span>
                </li>
              </ul>

              {state.subscribe_enabled ? (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-sm text-slate-700">
                    <strong className="text-[#0E3B40] text-lg">
                      ₦{Number(state.price_naira).toLocaleString('en-NG')}
                    </strong>{' '}
                    per {state.period_days} days
                    {state.auto_renew ? ', auto-renewing via Paystack' : ', renew in-app each period'}.
                    {' '}Grace period after a missed renewal: {state.grace_days} days.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void subscribe()}
                    className="mt-3 w-full py-3 rounded-2xl bg-[#147A84] hover:bg-[#0E5C63] disabled:opacity-50 text-white text-sm font-bold btn-press"
                  >
                    {busy ? 'Starting checkout…' : entitled ? 'Renew / extend Pro' : 'Subscribe to Artiva Pro'}
                  </button>
                  {entitled && !sub.cancel_at_period_end && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void cancel()}
                      className="mt-2 w-full py-3 rounded-2xl border border-slate-300 text-slate-700 text-sm font-bold disabled:opacity-50 btn-press"
                    >
                      Cancel at period end
                    </button>
                  )}
                  {entitled && sub.cancel_at_period_end && (
                    <p className="mt-2 text-xs text-slate-500">
                      Cancellation is set: Pro ends {formatDate(sub.entitled_until)} and
                      you return to Free. Nothing is deleted.
                    </p>
                  )}
                </div>
              ) : (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-sm font-bold text-[#0E3B40]">
                    Artiva Pro subscriptions are not available yet.
                  </p>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {state.unavailable_reason === 'paystack_not_configured'
                      ? 'Payments are not configured on this server yet, so Pro cannot be purchased right now.'
                      : 'The Pro price has not been set yet, so there is nothing to subscribe to right now.'}
                    {' '}Your Free plan, commission and profile are unchanged.
                    {entitled ? ' Your current Pro benefits above remain active until their end date.' : ''}
                  </p>
                  {entitled && !sub.cancel_at_period_end && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void cancel()}
                      className="mt-3 w-full py-3 rounded-2xl border border-slate-300 text-slate-700 text-sm font-bold disabled:opacity-50 btn-press"
                    >
                      Cancel at period end
                    </button>
                  )}
                </div>
              )}
            </section>

            <section className="bg-white rounded-3xl border border-slate-200 p-5">
              <h2 className="font-bold text-[#0E3B40] flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#147A84]" /> Profile analytics
              </h2>
              {entitled && analytics ? (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-slate-50 rounded-2xl py-3 px-1">
                      <p className="text-base font-bold text-[#0E3B40]">{analytics.views.total}</p>
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Profile views</p>
                    </div>
                    <div className="bg-slate-50 rounded-2xl py-3 px-1">
                      <p className="text-base font-bold text-[#0E3B40]">{analytics.bookings.from_profile}</p>
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Bookings from profile</p>
                    </div>
                    <div className="bg-slate-50 rounded-2xl py-3 px-1">
                      <p className="text-base font-bold text-[#0E3B40]">
                        {analytics.conversion_percent === null ? '-' : `${analytics.conversion_percent}%`}
                      </p>
                      <p className="text-[11px] font-bold text-slate-500 uppercase">Conversion</p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">{analytics.conversion_note}</p>
                  <ul className="text-xs text-slate-600 space-y-1">
                    <li>Views in the last 30 days: {analytics.views.last_30_days}</li>
                    <li>Total jobs: {analytics.bookings.total_jobs} · completed: {analytics.bookings.completed}</li>
                    <li>Quotes submitted: {analytics.quotes.submitted} · accepted: {analytics.quotes.accepted}</li>
                    <li>Fixed-price invites: {analytics.catalogue.invites} · accepted: {analytics.catalogue.accepted}</li>
                    <li>
                      Ratings: {analytics.ratings.count}
                      {analytics.ratings.average !== null ? ` · average ${analytics.ratings.average}` : ''}
                    </li>
                  </ul>
                </div>
              ) : (
                <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                  Detailed views, bookings and conversion for your own profile
                  are a Pro benefit. Your basic view and booking counts remain
                  on your public profile screen.
                </p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
