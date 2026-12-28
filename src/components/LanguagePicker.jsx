import React from 'react';
import { Globe } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { LANGUAGES } from '../i18n';

/**
 * Language picker (en/ha/yo/ig/pcm). Choice persists locally and, when
 * signed in, on the user profile via AppContext.setLanguage.
 */
export function LanguagePicker({ variant = 'light', className = '', compact = false }) {
  const { language, setLanguage, t } = useApp();
  const dark = variant === 'dark';
  if (compact) {
    // Globe + code pill; native select overlays it so the dropdown still
    // lists full native language names. Keeps mobile headers from overflowing.
    return (
      <label
        className={`relative inline-flex items-center gap-1 rounded-full border px-2 min-h-[44px] text-xs font-extrabold tracking-wide flex-shrink-0 ${
          dark ? 'border-white/25 text-[#E5E7EB] hover:bg-white/10' : 'border-slate-200 text-[#0E3B40] hover:bg-slate-100'
        } ${className}`}
      >
        <Globe className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
        <span aria-hidden="true">{String(language || 'en').toUpperCase()}</span>
        <span className="sr-only">{t('common.language')}</span>
        <select
          aria-label={t('common.language')}
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>{l.nativeLabel}</option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <label
      className={`inline-flex items-center gap-1.5 rounded-lg px-2 min-h-[44px] text-sm font-semibold ${
        dark ? 'text-[#E5E7EB] hover:bg-white/10' : 'text-[#0E3B40] hover:bg-slate-100'
      } ${className}`}
    >
      <Globe className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
      <span className="sr-only">{t('common.language')}</span>
      <select
        aria-label={t('common.language')}
        value={language}
        onChange={(e) => setLanguage(e.target.value)}
        className={`bg-transparent cursor-pointer max-w-[8.5rem] min-h-[44px] ${
          dark ? '[&>option]:text-slate-900' : ''
        }`}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>{l.nativeLabel}</option>
        ))}
      </select>
    </label>
  );
}
