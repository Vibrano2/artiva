import React from 'react';
import { FlaskConical } from 'lucide-react';
import { useApp } from '../context/AppContext';

/**
 * DEMO badge for demo artisans/suppliers (owner testing only,
 * docs/DEMO_DATA.md). Shown wherever a demo profile appears; demo
 * profiles are never shown as verified or real.
 */
export function DemoBadge({ show, className = '' }) {
  const { t } = useApp();
  if (!show) return null;
  return (
    <span
      title={t('demo.note')}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-purple-300 bg-purple-50 text-purple-900 text-[11px] font-extrabold uppercase tracking-wide ${className}`}
    >
      <FlaskConical className="w-3 h-3" />
      {t('demo.badge')}
    </span>
  );
}

export function isDemoArtisan(artisan) {
  return Boolean(artisan && (artisan.is_demo === true || artisan.isDemo === true));
}
