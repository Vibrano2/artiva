import React, { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { ApiService } from '../services';
import { useApp } from '../context/AppContext';

/**
 * Web push opt-in toggle (client + artisan dashboards).
 * Honest states: unsupported browser, server not configured yet,
 * permission denied, subscribed on this device. Turning it off removes
 * this device's subscription server-side and in the browser; in-app and
 * WhatsApp alerts are unaffected.
 */
export function PushAlertsToggle() {
  const { showToast } = useApp();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setError(null);
    try {
      setState(await ApiService.getPushState());
    } catch (err) {
      setError(err?.message || 'Push alert settings could not be loaded.');
    }
  };

  useEffect(() => { load(); }, []);

  const on = Boolean(state?.subscribedHere);
  const usable = Boolean(state?.supported && state?.configured);

  const toggle = async () => {
    if (!state || saving) return;
    setSaving(true);
    try {
      const next = on ? await ApiService.disablePush() : await ApiService.enablePush();
      setState(next);
      showToast(
        next.subscribedHere
          ? 'Push alerts on for this device.'
          : 'Push alerts off on this device. In-app alerts continue.',
        'success',
      );
    } catch (err) {
      showToast(err?.message || 'Could not update push alerts. Please try again.', 'error');
      load();
    } finally {
      setSaving(false);
    }
  };

  const description = error
    ? error
    : !state
      ? 'Loading…'
      : !state.supported
        ? 'Not supported in this browser. On iPhone, add Artiva to your Home Screen first.'
        : !state.configured
          ? 'Coming soon — alerts stay in-app until push is switched on.'
          : state.permission === 'denied'
            ? 'Blocked in your browser site settings. Allow notifications for Artiva to enable.'
            : on
              ? 'Job, payment, chat and dispute alerts on this device.'
              : 'Get job, payment, chat and dispute alerts even when Artiva is closed.';

  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-[#E8F5F6] text-[#147A84] flex items-center justify-center flex-shrink-0">
        <BellRing className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-[#0E3B40] font-['Outfit',sans-serif]">Push notifications</p>
        <p className="text-[11px] text-slate-500 leading-snug">{description}</p>
        {error && (
          <button onClick={load} className="text-[11px] font-bold text-[#147A84] mt-1 btn-press">
            Retry
          </button>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Push notifications on this device"
        disabled={!state || saving || (!usable && !on)}
        onClick={toggle}
        className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 btn-press disabled:opacity-50 ${
          on ? 'bg-emerald-500' : 'bg-slate-300'
        }`}
      >
        <span
          className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${
            on ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  );
}
