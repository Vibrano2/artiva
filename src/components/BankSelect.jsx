import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

/**
 * Nigerian bank picker: users search and select their bank by NAME.
 * The Paystack bank code is an internal value only, it is never
 * displayed or typed by the user (owner rule, 2026-12-29).
 */
export function BankSelect({ banks = [], value, onChange, id = 'bank-select', label, searchPlaceholder, chooseLabel, inputClassName = 'input-field' }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...banks].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return q ? list.filter((b) => String(b.name).toLowerCase().includes(q)) : list;
  }, [banks, query]);
  const selected = banks.find((b) => String(b.code) === String(value));
  return (
    <div className="space-y-2">
      {label && <label className="field-label" htmlFor={id}>{label}</label>}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className={`${inputClassName} pl-9`}
        />
      </div>
      <select
        id={id}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        className={inputClassName}
        aria-label={label}
      >
        <option value="">{chooseLabel}</option>
        {selected && !filtered.some((b) => String(b.code) === String(value)) && (
          <option value={selected.code}>{selected.name}</option>
        )}
        {filtered.map((bank) => (
          <option key={bank.code || bank.id} value={bank.code}>{bank.name}</option>
        ))}
      </select>
    </div>
  );
}
