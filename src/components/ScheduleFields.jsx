import React from 'react';
import { CalendarClock, Zap } from 'lucide-react';

/**
 * ASAP vs scheduled picker. Value: { mode: 'asap'|'scheduled',
 * scheduledFor: datetime-local string, durationMinutes }.
 * Times are interpreted by the server as Africa/Lagos via ISO conversion
 * in the caller (new Date(value).toISOString()).
 */
export function ScheduleFields({ value, onChange }) {
  const mode = value?.mode || 'asap';
  const set = (patch) => onChange({ mode, scheduledFor: '', durationMinutes: 120, ...value, ...patch });
  const min = new Date(Date.now() + 30 * 60 * 1000).toISOString().slice(0, 16);
  const max = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => set({ mode: 'asap' })}
          className={`py-2.5 px-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
            mode === 'asap'
              ? 'bg-[#147A84] text-white border-[#147A84] shadow-xs'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          <Zap className="w-3.5 h-3.5" /> As soon as possible
        </button>
        <button
          type="button"
          onClick={() => set({ mode: 'scheduled' })}
          className={`py-2.5 px-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
            mode === 'scheduled'
              ? 'bg-[#147A84] text-white border-[#147A84] shadow-xs'
              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
          }`}
        >
          <CalendarClock className="w-3.5 h-3.5" /> Schedule for later
        </button>
      </div>
      {mode === 'scheduled' && (
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Date & time</span>
            <input
              type="datetime-local"
              min={min}
              max={max}
              value={value.scheduledFor || ''}
              onChange={(e) => set({ scheduledFor: e.target.value })}
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
              required
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">Estimated duration</span>
            <select
              value={value.durationMinutes || 120}
              onChange={(e) => set({ durationMinutes: Number(e.target.value) })}
              className="w-full p-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-[#0E3B40] focus:border-[#147A84] focus:outline-hidden"
            >
              {[30, 60, 90, 120, 180, 240, 360, 480].map((m) => (
                <option key={m} value={m}>{m < 60 ? `${m} mins` : `${m / 60} hr${m > 60 ? 's' : ''}`}</option>
              ))}
            </select>
          </label>
          <p className="col-span-2 text-[11px] text-slate-500">
            Only artisans available at that time (Africa/Lagos) will be matched. You&apos;ll both get a reminder the day before and 2 hours before.
          </p>
        </div>
      )}
    </div>
  );
}

export function schedulePayload(value) {
  if (!value || value.mode !== 'scheduled' || !value.scheduledFor) return {};
  return {
    scheduled_for: new Date(value.scheduledFor).toISOString(),
    duration_minutes: Number(value.durationMinutes) || 120,
  };
}
