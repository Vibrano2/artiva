import React, { useCallback, useEffect, useState } from 'react';
import {
  Ban, CheckCircle2, Flag, MapPin, RefreshCw, Siren,
} from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Admin safety queue: SOS incidents and user reports, oldest first.
 * Acknowledge/resolve with notes (audit-logged server-side) and a suspend
 * shortcut. Artiva alerts admins + emergency contacts only — there is no
 * police/emergency-services integration to trigger from here.
 */

const inputClass = 'w-full p-3 bg-white border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden';

function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-NG', {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export function AdminSafetyScreen() {
  const { showToast } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState('');
  const [notes, setNotes] = useState({});
  const [suspendReason, setSuspendReason] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setData(await ApiService.getAdminSafety());
    } catch (err) {
      setLoadError(err?.message || 'Safety queue could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (key, fn, successMessage) => {
    setBusy(key);
    try {
      const result = await fn();
      showToast(successMessage || result?.message || 'Done.', 'success');
      await load();
      return result;
    } catch (err) {
      showToast(err?.message || 'Something went wrong. Please try again.', 'error');
      return null;
    } finally {
      setBusy('');
    }
  };

  const suspend = async (uid) => {
    const reason = (suspendReason[uid] || '').trim();
    if (!reason) {
      showToast('Enter a suspension reason first (audit-logged).', 'error');
      return;
    }
    await run(`suspend-${uid}`, () => ApiService.adminSuspendUser(uid, reason), 'User suspended.');
  };

  const incidents = data?.incidents || [];
  const reports = data?.reports || [];

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Safety queue" backTo="admin_dash" />
      <main className="max-w-3xl mx-auto px-4 py-5 space-y-5">
        <div className="bg-slate-900 text-white p-5 rounded-3xl flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <Siren className="w-7 h-7 text-red-400 shrink-0" />
            <div>
              <h1 className="text-lg font-bold font-['Outfit',sans-serif]">Safety queue</h1>
              <p className="text-xs text-slate-300">
                {data
                  ? `${data.counts.open_incidents} open SOS · ${data.counts.open_reports} open reports — oldest first`
                  : 'SOS incidents and user reports, oldest first.'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Artiva alerts admins + emergency contacts only. No police/emergency
                integration — advise callers to dial 112 in immediate danger.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={load}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-1.5 rounded-full text-sm font-bold bg-white/10 text-white disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {loading && !data ? (
          <div className="flex justify-center py-12">
            <div className="w-8 h-8 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : loadError && !data ? (
          <div className="bg-white rounded-3xl border border-red-200 p-6 text-center space-y-3">
            <p className="text-xs text-red-700">Couldn&apos;t load the safety queue: {loadError}</p>
            <button type="button" onClick={load} className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-xl">
              Try again
            </button>
          </div>
        ) : data && (
          <>
            <section className="space-y-3">
              <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif] flex items-center gap-1.5">
                <Siren className="w-4 h-4 text-red-600" /> Open SOS incidents ({incidents.length})
              </h2>
              {incidents.length === 0 && (
                <p className="bg-white rounded-2xl border border-slate-200 p-4 text-xs text-slate-500 text-center flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> No open SOS incidents.
                </p>
              )}
              {incidents.map((incident) => (
                <article key={incident.id} className="bg-white rounded-2xl border border-red-200 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[#0E3B40] capitalize">
                      {incident.trade || 'Job'} SOS · {incident.status}
                    </p>
                    <span className="text-[11px] text-slate-500">{formatWhen(incident.created_at)}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Triggered by {incident.triggerer_role} ({incident.triggerer_id}) · job {incident.job_id}
                    {incident.area ? ` · ${incident.area}` : ''}
                    {incident.job_status ? ` · job ${incident.job_status}` : ''}
                  </p>
                  {incident.note && (
                    <p className="text-xs text-slate-700 bg-red-50 rounded-xl px-3 py-2">{incident.note}</p>
                  )}
                  {incident.location && (
                    <p className="text-[11px] text-slate-600 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-red-600" />
                      SOS location shared ·{' '}
                      <a
                        className="font-bold text-[#147A84] underline"
                        href={`https://www.google.com/maps?q=${incident.location.lat},${incident.location.lng}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open in Maps
                      </a>
                    </p>
                  )}
                  {(incident.shared_locations || []).filter((l) => l.latest).map((loc) => (
                    <p key={loc.uid} className="text-[11px] text-slate-600 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#147A84]" />
                      {loc.role} live location ({loc.sharing ? 'sharing' : 'stopped'}, updated {formatWhen(loc.latest.at)}) ·{' '}
                      <a
                        className="font-bold text-[#147A84] underline"
                        href={`https://www.google.com/maps?q=${loc.latest.lat},${loc.latest.lng}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open in Maps
                      </a>
                    </p>
                  ))}
                  <p className="text-[11px] text-slate-500">
                    Alerts: {(incident.alerts?.admins || []).length} admin(s) in-app ·{' '}
                    {(incident.alerts?.emergency_contacts || []).map(
                      (c) => `${c.name}: WhatsApp ${c.whatsapp_status}`,
                    ).join(' · ') || 'no emergency contacts saved'}
                  </p>
                  <textarea
                    value={notes[incident.id] || ''}
                    onChange={(e) => setNotes({ ...notes, [incident.id]: e.target.value })}
                    placeholder="Resolution notes (required to resolve)"
                    rows={2}
                    className={inputClass}
                  />
                  <div className="flex flex-wrap gap-2">
                    {incident.status === 'open' && (
                      <button
                        type="button"
                        disabled={busy === `ack-${incident.id}`}
                        onClick={() => run(
                          `ack-${incident.id}`,
                          () => ApiService.adminAcknowledgeIncident(incident.id),
                          'Incident acknowledged.',
                        )}
                        className="px-3 py-2 bg-amber-100 text-amber-900 text-[11px] font-bold rounded-xl disabled:opacity-50 btn-press"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy === `res-${incident.id}` || !(notes[incident.id] || '').trim()}
                      onClick={() => run(
                        `res-${incident.id}`,
                        () => ApiService.adminResolveIncident(incident.id, notes[incident.id].trim()),
                        'Incident resolved.',
                      )}
                      className="px-3 py-2 bg-emerald-600 text-white text-[11px] font-bold rounded-xl disabled:opacity-50 btn-press"
                    >
                      Resolve
                    </button>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <input
                      value={suspendReason[incident.counterparty_id] || ''}
                      onChange={(e) => setSuspendReason({
                        ...suspendReason, [incident.counterparty_id]: e.target.value,
                      })}
                      placeholder="Suspension reason for counterparty (audit-logged)"
                      className={inputClass}
                    />
                    <button
                      type="button"
                      disabled={busy === `suspend-${incident.counterparty_id}`}
                      onClick={() => suspend(incident.counterparty_id)}
                      className="px-3 bg-red-600 text-white text-[11px] font-bold rounded-2xl disabled:opacity-50 btn-press flex items-center gap-1 shrink-0"
                    >
                      <Ban className="w-3.5 h-3.5" /> Suspend counterparty
                    </button>
                  </div>
                </article>
              ))}
            </section>

            <section className="space-y-3">
              <h2 className="font-bold text-[#0E3B40] font-['Outfit',sans-serif] flex items-center gap-1.5">
                <Flag className="w-4 h-4 text-amber-600" /> Open reports ({reports.length})
              </h2>
              {reports.length === 0 && (
                <p className="bg-white rounded-2xl border border-slate-200 p-4 text-xs text-slate-500 text-center flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> No open reports.
                </p>
              )}
              {reports.map((report) => (
                <article key={report.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[#0E3B40] capitalize">
                      {report.category} report · {report.status}
                    </p>
                    <span className="text-[11px] text-slate-500">{formatWhen(report.created_at)}</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Reporter {report.reporter_id} → reported {report.reported_id}
                    {report.job_id ? ` · job ${report.job_id}` : ''}
                  </p>
                  <p className="text-xs text-slate-700 bg-slate-50 rounded-xl px-3 py-2">{report.description}</p>
                  <textarea
                    value={notes[report.id] || ''}
                    onChange={(e) => setNotes({ ...notes, [report.id]: e.target.value })}
                    placeholder="Resolution notes (required to resolve)"
                    rows={2}
                    className={inputClass}
                  />
                  <div className="flex flex-wrap gap-2">
                    {report.status === 'open' && (
                      <button
                        type="button"
                        disabled={busy === `rack-${report.id}`}
                        onClick={() => run(
                          `rack-${report.id}`,
                          () => ApiService.adminAcknowledgeReport(report.id),
                          'Report acknowledged.',
                        )}
                        className="px-3 py-2 bg-amber-100 text-amber-900 text-[11px] font-bold rounded-xl disabled:opacity-50 btn-press"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy === `rres-${report.id}` || !(notes[report.id] || '').trim()}
                      onClick={() => run(
                        `rres-${report.id}`,
                        () => ApiService.adminResolveReport(report.id, notes[report.id].trim()),
                        'Report resolved.',
                      )}
                      className="px-3 py-2 bg-emerald-600 text-white text-[11px] font-bold rounded-xl disabled:opacity-50 btn-press"
                    >
                      Resolve
                    </button>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <input
                      value={suspendReason[report.reported_id] || ''}
                      onChange={(e) => setSuspendReason({
                        ...suspendReason, [report.reported_id]: e.target.value,
                      })}
                      placeholder="Suspension reason for reported user (audit-logged)"
                      className={inputClass}
                    />
                    <button
                      type="button"
                      disabled={busy === `suspend-${report.reported_id}`}
                      onClick={() => suspend(report.reported_id)}
                      className="px-3 bg-red-600 text-white text-[11px] font-bold rounded-2xl disabled:opacity-50 btn-press flex items-center gap-1 shrink-0"
                    >
                      <Ban className="w-3.5 h-3.5" /> Suspend reported user
                    </button>
                  </div>
                </article>
              ))}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
