import React, { useEffect, useState } from 'react';
import { CalendarClock, MapPin, PhoneCall, ShieldCheck, UserRound } from 'lucide-react';
import { ApiService } from '../services';
import { ArtivaLogo } from '../components/ArtivaLogo';

/**
 * Public, no-login job status for a trusted person holding a signed,
 * expiring share link. Limited by design: trade, artisan first name +
 * trust tier, scheduled time, area and timeline — never exact address,
 * phone numbers, or amounts.
 */
export function SharedJobStatusScreen({ token }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await ApiService.getSharedJobStatus(token);
        if (!cancelled) setData(result);
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || 'This job status link is invalid, expired, or was revoked.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [token]);

  const formatWhen = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-NG', {
      weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8]">
      <header className="bg-white border-b border-slate-200 px-4 py-3 flex items-center gap-2">
        <ArtivaLogo size="sm" showWordmark={false} />
        <div>
          <p className="font-extrabold text-[#0E3B40] font-['Outfit',sans-serif] leading-tight">Artiva job status</p>
          <p className="text-[11px] text-slate-500">Shared with you by a job participant</p>
        </div>
      </header>
      <main className="max-w-md mx-auto px-4 py-5 space-y-4 pb-10">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-8 h-8 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-[#0E3B40]">Link unavailable</p>
            <p className="text-xs text-slate-500">{error}</p>
            <p className="text-xs text-slate-500">
              Ask the person who shared it for a fresh link. If you believe they
              are in immediate danger, call <a href="tel:112" className="font-extrabold underline">112</a>.
            </p>
          </div>
        ) : data && (
          <>
            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-lg font-extrabold text-[#0E3B40] font-['Outfit',sans-serif] capitalize">
                  {data.trade} job
                </h1>
                <span className="px-2.5 py-1 bg-[#E8F5F6] text-[#0E5C63] text-[11px] font-extrabold rounded-full">
                  {data.status_label}
                </span>
              </div>
              {data.artisan && (
                <p className="text-sm text-slate-600 flex items-center gap-1.5">
                  <UserRound className="w-4 h-4 text-[#147A84]" />
                  Artisan: <strong className="text-[#0E3B40]">{data.artisan.first_name}</strong>
                  {data.artisan.trust_tier_label ? ` · ${data.artisan.trust_tier_label}` : ''}
                </p>
              )}
              {data.scheduled_for && (
                <p className="text-sm text-slate-600 flex items-center gap-1.5">
                  <CalendarClock className="w-4 h-4 text-[#147A84]" />
                  Scheduled: {formatWhen(data.scheduled_for)}
                </p>
              )}
              {data.area && (
                <p className="text-sm text-slate-600 flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[#147A84]" />
                  Area: {data.area}
                </p>
              )}
              <p className="text-[11px] text-slate-500">
                This limited view expires {formatWhen(data.link_expires_at)}. Exact
                address, phone numbers and payment amounts are never shown here.
              </p>
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5">
              <h2 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] mb-3">Timeline</h2>
              {(data.timeline || []).length === 0 ? (
                <p className="text-xs text-slate-500">No updates yet.</p>
              ) : (
                <ol className="space-y-3">
                  {data.timeline.map((event, index) => (
                    <li key={`${event.type}-${event.at}-${index}`} className="flex gap-3">
                      <span className="mt-1 w-2.5 h-2.5 rounded-full bg-[#147A84] shrink-0" />
                      <span>
                        <span className="block text-sm font-semibold text-[#0E3B40]">{event.label}</span>
                        <span className="block text-[11px] text-slate-500">{formatWhen(event.at)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <p className="text-[11px] leading-relaxed bg-amber-50 border border-amber-200 text-amber-900 rounded-2xl px-3.5 py-3 flex gap-2">
              <PhoneCall className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Artiva is not an emergency service and cannot send help. If you
                believe this person is in immediate danger, call{' '}
                <a href="tel:112" className="font-extrabold underline">112</a>.
              </span>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
