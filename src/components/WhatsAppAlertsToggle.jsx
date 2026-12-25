import React, { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { ApiService } from '../services';
import { useApp } from '../context/AppContext';

/**
 * WhatsApp job-alerts toggle (client + artisan dashboards).
 * Honest states: loading, load error with retry, saving, and a note when the
 * server has no WhatsApp configured yet or no phone is on file.
 */
export function WhatsAppAlertsToggle() {
  const { showToast } = useApp();
  const [prefs, setPrefs] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setError(null);
    try {
      setPrefs(await ApiService.getWhatsAppPreferences());
    } catch (err) {
      setError(err?.message || 'WhatsApp alert settings could not be loaded.');
    }
  };

  useEffect(() => { load(); }, []);

  const toggle = async () => {
    if (!prefs || saving) return;
    const next = !prefs.whatsappOptIn;
    setSaving(true);
    try {
      const updated = await ApiService.setWhatsAppOptIn(next);
      setPrefs(updated);
      showToast(next ? 'WhatsApp job alerts on.' : 'WhatsApp job alerts off. In-app alerts continue.', 'success');
    } catch (err) {
      showToast(err?.message || 'Could not update WhatsApp alerts. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
        <MessageCircle className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-[#0E3B40] font-['Outfit',sans-serif]">WhatsApp job alerts</p>
        <p className="text-[11px] text-slate-500 leading-snug">
          {error
            ? error
            : !prefs
              ? 'Loading…'
              : !prefs.hasPhone
                ? 'Add a phone number to your profile to receive WhatsApp alerts.'
                : prefs.whatsappConfigured
                  ? 'Matches, escrow, arrival and payout alerts on WhatsApp. Reply STOP anytime.'
                  : 'Coming soon — alerts stay in-app until WhatsApp is switched on.'}
        </p>
        {error && (
          <button onClick={load} className="text-[11px] font-bold text-[#147A84] mt-1 btn-press">
            Retry
          </button>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(prefs?.whatsappOptIn)}
        aria-label="WhatsApp job alerts"
        disabled={!prefs || saving}
        onClick={toggle}
        className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 btn-press disabled:opacity-50 ${
          prefs?.whatsappOptIn ? 'bg-emerald-500' : 'bg-slate-300'
        }`}
      >
        <span
          className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${
            prefs?.whatsappOptIn ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  );
}
