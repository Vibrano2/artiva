import React, { useId } from 'react';
import { Building2, Navigation } from 'lucide-react';
import { NIGERIAN_CITIES } from '../services/constants';
import { useApp } from '../context/AppContext';

/**
 * User-selected location: searchable city (datalist, free text allowed)
 * plus free-text area. Never pre-filled with a default city or area;
 * callers pass the saved profile location or empty strings.
 */
export function LocationFields({ city, area, onChange, required = false, showNote = false }) {
  const { t } = useApp();
  const listId = useId();
  const inputClass = 'input-field mt-1.5';
  const quickCities = ['Abuja', 'Lagos', 'Port Harcourt', 'Ibadan', 'Kano', 'Benin City'];
  return (
    <div className="space-y-3 text-left">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('location.city')}>
        {quickCities.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange({ city: c, area })}
            aria-pressed={city === c}
            className={`min-h-[44px] px-3.5 py-2 rounded-full text-xs font-extrabold btn-press border ${
              city === c
                ? 'bg-[#F5B700] text-[#0E3B40] border-[#F5B700]'
                : 'bg-[#E8F5F6] text-[#0E5C63] border-teal-100 hover:bg-teal-100'
            }`}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-[13px] font-semibold text-[#0E3B40]">
          <span className="flex items-center gap-1"><Building2 className="w-3.5 h-3.5 text-[#147A84]" />{t('location.city')}{required ? ' *' : ''}</span>
          <input
            type="text"
            value={city}
            onChange={(e) => onChange({ city: e.target.value, area })}
            list={listId}
            autoComplete="address-level2"
            maxLength={80}
            placeholder={t('location.cityPlaceholder')}
            className={inputClass}
          />
          <datalist id={listId}>
            {NIGERIAN_CITIES.map((c) => <option key={c} value={c} />)}
          </datalist>
        </label>
        <label className="text-[13px] font-semibold text-[#0E3B40]">
          <span className="flex items-center gap-1"><Navigation className="w-3.5 h-3.5 text-[#147A84]" />{t('location.area')}</span>
          <input
            type="text"
            value={area}
            onChange={(e) => onChange({ city, area: e.target.value })}
            autoComplete="address-level3"
            maxLength={80}
            placeholder={t('location.areaPlaceholder')}
            className={inputClass}
          />
        </label>
      </div>
      {showNote && <p className="text-[11px] text-slate-500">{t('location.optionalNote')}</p>}
    </div>
  );
}
