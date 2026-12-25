import React from 'react';
import { Crown } from 'lucide-react';

/**
 * Artiva Pro chip. Shown only while the artisan is Pro-entitled
 * (is_pro from the API, recomputed server-side from subscription dates).
 */
export function ProChip({ artisan, isPro, className = '' }) {
  const entitled = isPro ?? artisan?.is_pro ?? artisan?.plan === 'pro';
  if (!entitled) return null;
  return (
    <span
      title="Artiva Pro subscriber"
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-extrabold uppercase tracking-wide ${className}`}
    >
      <Crown className="w-3 h-3" />
      Pro
    </span>
  );
}
