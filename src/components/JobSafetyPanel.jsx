import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Ban, CheckCircle2, Copy, Flag, KeyRound, Link2, MapPin,
  Navigation, PhoneCall, RefreshCw, Share2, ShieldCheck, Siren, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Per-job safety panel. Honest scope: SOS alerts the Artiva admin team and
 * your emergency contacts; Artiva is NOT connected to police or emergency
 * services — in immediate danger call 112.
 */

const REPORT_CATEGORIES = [
  ['harassment', 'Harassment'],
  ['fraud', 'Fraud / scam'],
  ['safety', 'Safety concern'],
  ['spam', 'Spam'],
  ['other', 'Other'],
];

const inputClass = 'w-full p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';

function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-NG', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export function JobSafetyPanel({ job, evidenceMessageIds = [] }) {
  // Recent chat message ids attached to report/block as metadata-only
  // evidence (voice notes flagged; no text/audio copied server-side).
  const evidence = evidenceMessageIds.length
    ? { message_ids: evidenceMessageIds.slice(-20) } : {};
  const { navigateTo, showToast, t } = useApp();
  const jobId = job?.job_id || job?.id;
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState('');
  const [codeEntry, setCodeEntry] = useState('');
  const [createdLink, setCreatedLink] = useState(null);
  const [sosOpen, setSosOpen] = useState(false);
  const [sosNote, setSosNote] = useState('');
  const [sosWithLocation, setSosWithLocation] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportCategory, setReportCategory] = useState('safety');
  const [reportText, setReportText] = useState('');
  const watchRef = useRef(null);
  const lastPingRef = useRef(0);

  const load = useCallback(async () => {
    if (!jobId) return;
    setLoading(true);
    setLoadError(null);
    try {
      setState(await ApiService.getJobSafety(jobId));
    } catch (err) {
      setLoadError(err?.message || 'Safety tools could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => { void load(); }, [load]);

  // Stop any geolocation watch when the panel unmounts. Sharing stays on
  // server-side until toggled off or the window ends; pings simply stop.
  useEffect(() => () => {
    if (watchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    }
  }, []);

  const run = async (key, fn, successMessage) => {
    setBusy(key);
    try {
      const result = await fn();
      if (successMessage) showToast(successMessage, 'success');
      await load();
      return result;
    } catch (err) {
      showToast(err?.message || 'Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      setBusy('');
    }
  };

  const copyText = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`, 'success');
    } catch {
      showToast('Copy failed — long-press to copy manually.', 'error');
    }
  };

  const shareLink = async () => {
    const result = await run('share', () => ApiService.createShareLink(jobId, 24));
    if (!result) return;
    const url = result.url?.startsWith('http')
      ? result.url
      : `${window.location.origin}${result.url}`;
    setCreatedLink({ ...result, url });
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Artiva job status',
          text: 'Follow my Artiva job status (limited view, expires in 24 hours):',
          url,
        });
      } catch { /* user cancelled share sheet; link stays visible below */ }
    }
  };

  const confirmCode = async () => {
    const result = await run(
      'code',
      () => ApiService.confirmArrivalCode(jobId, codeEntry.trim()),
      'Arrival confirmed. The client has been notified.',
    );
    if (result) setCodeEntry('');
  };

  const sendSos = async () => {
    let location = null;
    if (sosWithLocation && navigator.geolocation) {
      location = await new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => resolve({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          }),
          () => resolve(null),
          { timeout: 8000, maximumAge: 60000 },
        );
      });
      if (!location) {
        showToast('Location could not be read; SOS will be sent without it.', 'info');
      }
    }
    const result = await run('sos', () => ApiService.triggerSos(jobId, {
      note: sosNote.trim() || undefined,
      location: location || undefined,
    }));
    if (result) {
      setSosOpen(false);
      setSosNote('');
      const contacts = result.alerts_summary?.emergency_contacts || [];
      const sent = contacts.filter((c) => c.whatsapp_status === 'sent').length;
      showToast(
        contacts.length
          ? `SOS sent. Admins alerted; WhatsApp sent to ${sent}/${contacts.length} emergency contacts. In immediate danger call 112.`
          : 'SOS sent to the Artiva admin team. Add emergency contacts in the Safety Centre. In immediate danger call 112.',
        'success',
      );
    }
  };

  const toggleLocation = async () => {
    const turningOn = !state?.location?.my_sharing;
    if (!turningOn) {
      if (watchRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
      }
      await run('location', () => ApiService.setLocationSharing(jobId, false), 'Location sharing off.');
      return;
    }
    if (!navigator.geolocation) {
      showToast('This device does not support location sharing.', 'error');
      return;
    }
    // Explicit tap first, browser permission second — never silent.
    const result = await run('location', () => ApiService.setLocationSharing(jobId, true));
    if (!result) return;
    showToast('Location sharing on for this job only. It expires 1 hour after the job ends.', 'success');
    watchRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const nowMs = Date.now();
        if (nowMs - lastPingRef.current < 15000) return;
        lastPingRef.current = nowMs;
        ApiService.pingLocation(jobId, {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }).catch(() => {});
      },
      () => showToast('Location permission was denied or unavailable.', 'error'),
      { enableHighAccuracy: false, maximumAge: 30000 },
    );
  };

  const submitReport = async () => {
    const result = await run('report', () => ApiService.reportUser({
      reported_id: state.counterparty_id,
      category: reportCategory,
      description: reportText.trim(),
      job_id: jobId,
      ...evidence,
    }));
    if (result) {
      setReportOpen(false);
      setReportText('');
      showToast(result.message || 'Report sent to the Artiva admin team.', 'success');
    }
  };

  const toggleBlock = async () => {
    if (state.i_blocked_counterparty) {
      await run('block', () => ApiService.unblockUser(state.counterparty_id), 'User unblocked.');
    } else {
      await run(
        'block',
        () => ApiService.blockUser(state.counterparty_id, { job_id: jobId, ...evidence }),
        'Blocked. You will not be matched with each other again. This job is unaffected.',
      );
    }
  };

  if (!jobId) return null;
  if (loading && !state) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-4 text-center text-xs text-slate-500">
        Loading safety tools…
      </div>
    );
  }
  if (loadError && !state) {
    return (
      <div className="bg-red-50 rounded-2xl border border-red-200 p-4 text-center">
        <p className="text-xs font-semibold text-red-800">{loadError}</p>
        <button type="button" onClick={load} className="mt-2 text-xs font-bold text-red-800 underline">
          Retry
        </button>
      </div>
    );
  }
  if (!state) return null;

  const isClient = state.role === 'client';
  const counterpartyLocation = state.location?.counterparty_location;

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 space-y-4" aria-label="Job safety tools">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#147A84]" /> Safety tools
        </h3>
        <button
          type="button"
          onClick={() => navigateTo('safety_centre')}
          className="text-[11px] font-bold text-[#147A84] underline"
        >
          Safety Centre
        </button>
      </div>

      <p className="text-[11px] leading-relaxed bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2">
        SOS alerts the Artiva admin team and your emergency contacts. Artiva is
        <strong> not connected to police or emergency services</strong> — in immediate
        danger call <a href="tel:112" className="font-extrabold underline">112</a>.
      </p>

      {state.open_incident && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
          <p className="text-xs font-bold text-red-800 flex items-center gap-1.5">
            <Siren className="w-4 h-4" /> SOS open since {formatWhen(state.open_incident.created_at)}
          </p>
          <p className="text-[11px] text-red-700 mt-1">
            Admins and your emergency contacts were alerted. The other party was not told you triggered it.
          </p>
          <button
            type="button"
            disabled={busy === 'sos-cancel'}
            onClick={() => run(
              'sos-cancel',
              () => ApiService.cancelSos(state.open_incident.id, 'false alarm'),
              'SOS cancelled. Please tell your emergency contacts directly that you are safe.',
            )}
            className="mt-2 text-[11px] font-bold text-red-800 underline disabled:opacity-50"
          >
            Cancel SOS (false alarm)
          </button>
        </div>
      )}

      {/* Arrival code */}
      <div className="border border-slate-100 rounded-xl p-3">
        <p className="text-xs font-bold text-[#0E3B40] flex items-center gap-1.5">
          <KeyRound className="w-4 h-4 text-[#147A84]" /> Arrival code
        </p>
        {state.arrival.confirmed ? (
          <p className="text-[11px] text-emerald-700 font-semibold mt-1 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Arrival confirmed{state.arrival.arrived_at ? ` at ${formatWhen(state.arrival.arrived_at)}` : ''}.
          </p>
        ) : !state.funded ? (
          <p className="text-[11px] text-slate-500 mt-1">
            The 4-digit arrival code activates once payment is held in escrow.
            {isClient ? ' Show it to the artisan only when they arrive.' : ' Ask the client for it when you arrive.'}
          </p>
        ) : isClient ? (
          <div className="mt-2 flex items-center gap-3">
            <span className="text-3xl font-extrabold tracking-[0.3em] text-[#0E3B40] font-['Outfit',sans-serif]" aria-label={`Arrival code ${state.arrival.code}`}>
              {state.arrival.code}
            </span>
            <span className="text-[11px] text-slate-500 leading-snug">
              Show this to the artisan <strong>only when they arrive</strong> — they enter it to confirm start.
              <button
                type="button"
                disabled={busy === 'rotate'}
                onClick={() => run('rotate', () => ApiService.rotateArrivalCode(jobId), 'New arrival code generated.')}
                className="block mt-1 font-bold text-[#147A84] underline disabled:opacity-50"
              >
                Rotate code
              </button>
            </span>
          </div>
        ) : (
          <div className="mt-2">
            <p className="text-[11px] text-slate-500">
              Enter the 4-digit code the client shows you on arrival.
              {state.arrival.locked_until
                ? ` Locked until ${formatWhen(state.arrival.locked_until)} — ask the client to rotate the code.`
                : ` ${state.arrival.attempts_remaining} attempt(s) left.`}
            </p>
            <div className="flex gap-2 mt-2">
              <input
                inputMode="numeric"
                maxLength={4}
                value={codeEntry}
                onChange={(e) => setCodeEntry(e.target.value.replace(/\D/g, ''))}
                placeholder="1234"
                aria-label="Arrival code"
                className={`${inputClass} text-center text-lg tracking-[0.4em] font-extrabold`}
              />
              <button
                type="button"
                disabled={busy === 'code' || codeEntry.length !== 4}
                onClick={confirmCode}
                className="px-4 bg-[#147A84] text-white text-xs font-bold rounded-2xl disabled:opacity-50 btn-press"
              >
                Confirm arrival
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Share status link */}
      <div className="border border-slate-100 rounded-xl p-3">
        <p className="text-xs font-bold text-[#0E3B40] flex items-center gap-1.5">
          <Share2 className="w-4 h-4 text-[#147A84]" /> Share job status
        </p>
        <p className="text-[11px] text-slate-500 mt-1">
          Send a trusted person a limited status view (trade, artisan first name
          and tier, scheduled time, area, timeline). No exact address, phone, or
          amounts. Link expires in 24 hours and can be revoked.
        </p>
        <button
          type="button"
          disabled={busy === 'share'}
          onClick={shareLink}
          className="mt-2 px-3 py-2 bg-[#E8F5F6] text-[#0E5C63] text-[11px] font-bold rounded-xl disabled:opacity-50 btn-press flex items-center gap-1.5"
        >
          <Link2 className="w-3.5 h-3.5" /> Create 24-hour share link
        </button>
        {createdLink && (
          <div className="mt-2 flex items-center gap-2">
            <input readOnly value={createdLink.url} aria-label="Share link" className={`${inputClass} text-[11px]`} />
            <button
              type="button"
              onClick={() => copyText(createdLink.url, 'Share link')}
              className="p-3 bg-slate-100 rounded-2xl text-slate-600 btn-press"
              aria-label="Copy share link"
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>
        )}
        {(state.share_links || []).filter((l) => !l.revoked && !l.expired).map((link) => (
          <div key={link.link_id} className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              Active link · expires {formatWhen(link.expires_at)} · {link.view_count} view(s)
            </span>
            <button
              type="button"
              disabled={busy === `revoke-${link.link_id}`}
              onClick={() => run(
                `revoke-${link.link_id}`,
                () => ApiService.revokeShareLink(jobId, link.link_id),
                'Share link revoked.',
              )}
              className="font-bold text-red-700 underline disabled:opacity-50"
            >
              Revoke
            </button>
          </div>
        ))}
      </div>

      {/* Live location */}
      <div className="border border-slate-100 rounded-xl p-3">
        <p className="text-xs font-bold text-[#0E3B40] flex items-center gap-1.5">
          <Navigation className="w-4 h-4 text-[#147A84]" /> Live location (opt-in)
        </p>
        <p className="text-[11px] text-slate-500 mt-1">
          Only for this job, only while you keep it on, visible only to the other
          party (and Artiva admins during an SOS incident). Stored locations are
          deleted 1 hour after the job ends.
        </p>
        <div className="flex items-center gap-2 mt-2">
          <button
            type="button"
            disabled={busy === 'location'}
            onClick={toggleLocation}
            className={`px-3 py-2 text-[11px] font-bold rounded-xl disabled:opacity-50 btn-press ${
              state.location?.my_sharing
                ? 'bg-red-50 text-red-700 border border-red-200'
                : 'bg-[#E8F5F6] text-[#0E5C63]'
            }`}
          >
            {state.location?.my_sharing ? 'Stop sharing my location' : 'Share my location for this job'}
          </button>
          <button
            type="button"
            onClick={load}
            className="p-2 bg-slate-100 rounded-xl text-slate-600 btn-press"
            aria-label="Refresh safety status"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
        {counterpartyLocation ? (
          <p className="text-[11px] text-slate-600 mt-2 flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-[#147A84]" />
            Other party location updated {formatWhen(counterpartyLocation.at)} ·{' '}
            <a
              className="font-bold text-[#147A84] underline"
              href={`https://www.google.com/maps?q=${counterpartyLocation.lat},${counterpartyLocation.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              Open in Maps
            </a>
          </p>
        ) : (
          <p className="text-[11px] text-slate-500 mt-2">The other party is not sharing location.</p>
        )}
      </div>

      {/* SOS */}
      {!state.open_incident && (
        <div>
          {!sosOpen ? (
            <button
              type="button"
              onClick={() => setSosOpen(true)}
              className="w-full py-3 bg-red-600 text-white font-extrabold text-sm rounded-2xl btn-press flex items-center justify-center gap-2"
            >
              <Siren className="w-4 h-4" /> {t('safety.sos')}
            </button>
          ) : (
            <div className="border border-red-200 bg-red-50 rounded-xl p-3 space-y-2">
              <p className="text-xs font-bold text-red-800 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" /> {t('safety.sosConfirm')}
              </p>
              <p className="text-[11px] text-red-700 leading-relaxed">
                This alerts the Artiva admin team and your {state.emergency_contacts_count} emergency
                contact(s) on WhatsApp. The other party is not told you triggered it.
                Artiva cannot send police or an ambulance — in immediate danger call 112 first.
              </p>
              {state.emergency_contacts_count === 0 && (
                <button
                  type="button"
                  onClick={() => navigateTo('safety_centre')}
                  className="text-[11px] font-bold text-red-800 underline"
                >
                  Add emergency contacts first
                </button>
              )}
              <textarea
                value={sosNote}
                onChange={(e) => setSosNote(e.target.value)}
                placeholder="Optional note for admins/contacts (what is happening?)"
                rows={2}
                className={inputClass}
              />
              <label className="flex items-center gap-2 text-[11px] font-semibold text-red-800">
                <input
                  type="checkbox"
                  checked={sosWithLocation}
                  onChange={(e) => setSosWithLocation(e.target.checked)}
                />
                Include my current location (browser will ask permission)
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy === 'sos'}
                  onClick={sendSos}
                  className="flex-1 py-2.5 bg-red-600 text-white text-xs font-extrabold rounded-xl disabled:opacity-50 btn-press"
                >
                  {busy === 'sos' ? 'Sending…' : 'Yes, send SOS'}
                </button>
                <button
                  type="button"
                  onClick={() => setSosOpen(false)}
                  className="px-4 py-2.5 bg-white border border-slate-200 text-xs font-bold rounded-xl btn-press flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" /> Cancel
                </button>
                <a
                  href="tel:112"
                  className="px-4 py-2.5 bg-[#0E3B40] text-white text-xs font-extrabold rounded-xl flex items-center gap-1"
                >
                  <PhoneCall className="w-3.5 h-3.5" /> Call 112
                </a>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Report / block */}
      {state.counterparty_id && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setReportOpen((v) => !v)}
            className="px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold rounded-xl btn-press flex items-center gap-1.5"
          >
            <Flag className="w-3.5 h-3.5" /> Report user
          </button>
          <button
            type="button"
            disabled={busy === 'block'}
            onClick={toggleBlock}
            className="px-3 py-2 bg-slate-100 text-slate-700 text-[11px] font-bold rounded-xl disabled:opacity-50 btn-press flex items-center gap-1.5"
          >
            <Ban className="w-3.5 h-3.5" />
            {state.i_blocked_counterparty ? 'Unblock user' : 'Block user'}
          </button>
          {state.blocked_with_counterparty && !state.i_blocked_counterparty && (
            <span className="text-[11px] text-slate-500 self-center">
              You are blocked from future jobs with each other.
            </span>
          )}
        </div>
      )}
      {reportOpen && (
        <div className="border border-amber-200 bg-amber-50 rounded-xl p-3 space-y-2">
          <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-widest">
            Category
            <select
              value={reportCategory}
              onChange={(e) => setReportCategory(e.target.value)}
              className={`${inputClass} mt-1`}
            >
              {REPORT_CATEGORIES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <textarea
            value={reportText}
            onChange={(e) => setReportText(e.target.value)}
            placeholder="Describe what happened. Admins review reports; the other user is not shown your report."
            rows={3}
            className={inputClass}
          />
          <button
            type="button"
            disabled={busy === 'report' || reportText.trim().length < 10}
            onClick={submitReport}
            className="w-full py-2.5 bg-amber-600 text-white text-xs font-extrabold rounded-xl disabled:opacity-50 btn-press"
          >
            Send report to admins
          </button>
        </div>
      )}

      {/* Timeline */}
      {(state.timeline || []).length > 0 && (
        <div>
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-1.5">
            Safety timeline
          </p>
          <ul className="space-y-1">
            {state.timeline.slice(-8).map((event, index) => (
              <li key={`${event.type}-${event.at}-${index}`} className="text-[11px] text-slate-500 flex justify-between gap-2">
                <span>{event.type.replaceAll('_', ' ')}</span>
                <span>{formatWhen(event.at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
