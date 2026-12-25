import React, { useEffect, useState } from 'react';
import { CalendarClock, Plus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Weekly availability grid + blocked dates. Until an artisan saves a
 * schedule they are treated as available any time (the Available/Offline
 * toggle still applies); once saved, scheduled jobs must fit these windows.
 */
export function AvailabilityEditor() {
  const { showToast } = useApp();
  const [days, setDays] = useState(() => DAYS.map(() => ({ enabled: false, start: '08:00', end: '18:00' })));
  const [blockedDates, setBlockedDates] = useState([]);
  const [newBlocked, setNewBlocked] = useState('');
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    ApiService.getAvailability()
      .then((availability) => {
        if (cancelled) return;
        setConfigured(Boolean(availability.configured));
        setBlockedDates(availability.blockedDates || []);
        setDays(DAYS.map((_, day) => {
          const windows = availability.weekly?.[day] || availability.weekly?.[String(day)] || [];
          return windows.length
            ? { enabled: true, start: windows[0].start, end: windows[0].end }
            : { enabled: false, start: '08:00', end: '18:00' };
        }));
      })
      .catch((err) => { if (!cancelled) setError(err?.message || 'Availability could not be loaded.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await ApiService.updateAvailability({
        weekly: days.map((d, day) => ({ day, enabled: d.enabled, start: d.start, end: d.end })),
        blockedDates,
      });
      setConfigured(true);
      showToast('Availability schedule saved.', 'success');
    } catch (err) {
      setError(err?.message || 'Could not save availability.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return null;

  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
      <h3 className="font-bold text-[#0E3B40] text-sm font-['Outfit',sans-serif] flex items-center gap-1.5">
        <CalendarClock className="w-4 h-4 text-[#147A84]" /> Weekly Availability
      </h3>
      <p className="text-[11px] text-slate-500">
        {configured
          ? 'Scheduled jobs are only matched inside these hours (Africa/Lagos).'
          : 'Not set yet — you can be matched at any time. Set your hours so scheduled jobs fit your week.'}
      </p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="space-y-2">
        {DAYS.map((label, day) => (
          <div key={label} className="flex items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 w-24 shrink-0 font-semibold text-[#0E3B40]">
              <input
                type="checkbox"
                checked={days[day].enabled}
                onChange={(e) => setDays((prev) => prev.map((d, i) => (i === day ? { ...d, enabled: e.target.checked } : d)))}
                className="accent-[#147A84]"
              />
              {label.slice(0, 3)}
            </label>
            <input
              type="time"
              disabled={!days[day].enabled}
              value={days[day].start}
              onChange={(e) => setDays((prev) => prev.map((d, i) => (i === day ? { ...d, start: e.target.value } : d)))}
              className="p-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold disabled:opacity-40"
            />
            <span className="text-slate-500">to</span>
            <input
              type="time"
              disabled={!days[day].enabled}
              value={days[day].end}
              onChange={(e) => setDays((prev) => prev.map((d, i) => (i === day ? { ...d, end: e.target.value } : d)))}
              className="p-2 bg-slate-50 border border-slate-200 rounded-xl font-semibold disabled:opacity-40"
            />
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Blocked dates</span>
        <div className="flex flex-wrap gap-1.5">
          {blockedDates.map((date) => (
            <span key={date} className="inline-flex items-center gap-1 px-2 py-1 bg-red-50 text-red-700 text-[11px] font-bold rounded-full">
              {date}
              <button type="button" aria-label={`Remove ${date}`} onClick={() => setBlockedDates((prev) => prev.filter((d) => d !== date))}>
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {blockedDates.length === 0 && <span className="text-[11px] text-slate-500">None</span>}
        </div>
        <div className="flex gap-2">
          <input
            type="date"
            value={newBlocked}
            onChange={(e) => setNewBlocked(e.target.value)}
            className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold"
          />
          <button
            type="button"
            disabled={!newBlocked}
            onClick={() => {
              setBlockedDates((prev) => [...new Set([...prev, newBlocked])].sort());
              setNewBlocked('');
            }}
            className="px-3 py-2 bg-slate-100 text-[#0E3B40] text-xs font-bold rounded-xl flex items-center gap-1 disabled:opacity-40 btn-press"
          >
            <Plus className="w-3.5 h-3.5" /> Block
          </button>
        </div>
      </div>
      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="w-full py-3 bg-[#147A84] hover:bg-[#0E5C63] text-white text-xs font-extrabold rounded-xl disabled:opacity-50 btn-press"
      >
        {saving ? 'Saving…' : 'Save Availability'}
      </button>
    </div>
  );
}
