import React, { useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

/**
 * Nigerian bank picker: users search and select their bank by NAME.
 * The Paystack bank code is an internal value only, it is never
 * displayed or typed by the user (owner rule, 2026-12-29).
 * Search shows matching banks immediately below the field; a native
 * select hid the filtered options on mobile, so typing looked broken.
 */
export function BankSelect({ banks = [], value, onChange, id = 'bank-select', label, searchPlaceholder, chooseLabel, noResultsLabel = 'No bank found. Try another name.', inputClassName = 'input-field' }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const selected = banks.find((b) => String(b.code) === String(value));
  const filtered = useMemo(() => {
    const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const q = normalize(query);
    const list = [...banks].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    if (!q) return list.slice(0, 50);
    const rank = (bank) => {
      const name = normalize(bank.name);
      if (name === q) return 0;
      if (name.startsWith(q)) return 1;
      if (name.includes(q)) return 2;
      return 3;
    };
    return list
      .filter((bank) => rank(bank) < 3)
      .sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)))
      .slice(0, 50);
  }, [banks, query]);

  const choose = (bank) => {
    onChange(bank.code);
    setQuery('');
    setOpen(false);
  };

  return (
    <div
      className="space-y-2 relative"
      ref={containerRef}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      {label && <label className="field-label" htmlFor={id}>{label}</label>}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id={id}
          type="search"
          autoComplete="off"
          value={open ? query : (selected?.name || query)}
          onFocus={() => { setOpen(true); setQuery(''); }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          placeholder={banks.length ? searchPlaceholder : chooseLabel}
          aria-label={searchPlaceholder}
          aria-expanded={open}
          className={`${inputClassName} pl-9 pr-9`}
        />
        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>
      {open && (
        <div className="absolute z-30 left-0 right-0 top-full mt-1 max-h-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl py-1" role="listbox" aria-label={label}>
          {banks.length === 0 && (
            <p className="px-4 py-3 text-sm text-slate-500">{chooseLabel}</p>
          )}
          {banks.length > 0 && filtered.length === 0 && (
            <p className="px-4 py-3 text-sm text-slate-500">{noResultsLabel}</p>
          )}
          {filtered.map((bank) => {
            const isSelected = String(bank.code) === String(value);
            return (
              <button
                key={bank.code || bank.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseDown={(event) => { event.preventDefault(); choose(bank); }}
                onClick={() => choose(bank)}
                className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold ${isSelected ? 'bg-[#FFF3C4] text-[#0E3B40]' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                <span>{bank.name}</span>
                {isSelected && <Check className="w-4 h-4 flex-shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
