import React from 'react';
import { ShieldCheck, Star, MapPin, CheckCircle, Award, ChevronRight } from 'lucide-react';
import { FavoriteButton } from './FavoriteButton';
import { TrustChips } from './TrustBadges';
import { ProChip } from './ProChip';
import { DemoBadge, isDemoArtisan } from './DemoBadge';
import { artisanLocationText } from '../utils/artisanLocation';

export function ArtisanCard({ artisan, onSelect, selected = false, showSelectButton = true, isFavorite, onToggleFavorite }) {
  const displayName = artisan.name || [artisan.first_name, artisan.last_name].filter(Boolean).join(' ') || 'Artisan';
  const initials = displayName.replace(/^Demo Artisan:\s*/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  return (
    <div 
      className={`card-lift card-surface img-zoom p-5 ${
        selected ? 'border-[#147A84] ring-2 ring-[#147A84]/20' : 'border-slate-100'
      }`}
    >
      <div className="flex items-start gap-3.5">
        <div className="relative overflow-hidden rounded-2xl flex-shrink-0">
          {artisan.work_photos?.[0] ? (
            <img loading="lazy" decoding="async"
              src={artisan.work_photos[0]}
              alt={`${artisan.first_name} ${artisan.last_name}`}
              className="img-fade w-14 h-14 rounded-2xl object-cover border border-slate-100 shadow-xs"
            />
          ) : (
            <div className="w-14 h-14 rounded-2xl bg-[#0E3B40] text-white flex items-center justify-center font-extrabold text-lg" aria-hidden="true">{initials}</div>
          )}
          {artisan.verified && (
            <span className="absolute -bottom-1 -right-1 bg-[#147A84] text-white p-0.5 rounded-full ring-2 ring-white" title="Profile approved">
              <ShieldCheck className="w-3.5 h-3.5" />
            </span>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <h3 className="font-bold text-[#0E3B40] text-base font-['Outfit',sans-serif] truncate">
              {displayName}
            </h3>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {Number(artisan.reputation_score) > 0 && (
                <div className="flex items-center gap-1 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200/60">
                  <Star className="w-3.5 h-3.5 fill-[#FAB804] text-[#D59F0F]" />
                  <span className="text-xs font-bold text-amber-900">{artisan.reputation_score}</span>
                </div>
              )}
              {onToggleFavorite && (
                <FavoriteButton
                  isFavorite={isFavorite}
                  onToggle={onToggleFavorite}
                  label={`${artisan.first_name || 'this'} artisan`}
                />
              )}
            </div>
          </div>

          <p className="text-xs font-semibold text-[#147A84] mt-0.5">
            {artisan.trade} Specialist
          </p>

          <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
            <span className="flex items-center gap-0.5 text-slate-600 font-medium">
              <MapPin className="w-3.5 h-3.5 text-[#147A84]" />
              {Number.isFinite(artisan.distance_km) ? `${artisan.distance_km} km away` : 'Service area'}
            </span>
            <span>•</span>
            <span className="truncate">{artisanLocationText(artisan)}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 mt-3 pt-3 border-t border-slate-100 text-xs">
        {artisan.verified && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200/70 font-semibold text-[11px]">
            <CheckCircle className="w-3 h-3 text-emerald-600" />
            Identity Reviewed
          </span>
        )}

        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium text-[11px]">
          <Award className="w-3 h-3 text-[#147A84]" />
          {Number(artisan.completed_jobs || 0) > 0
            ? `${Number(artisan.completed_jobs)} Jobs Completed`
            : 'New on Artiva'}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
        <DemoBadge show={isDemoArtisan(artisan)} />
        <ProChip artisan={artisan} />
        <TrustChips artisan={artisan} />
      </div>

      {Array.isArray(artisan.services) && artisan.services.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2.5">
          {artisan.services.slice(0, 3).map((service, idx) => (
            <span key={idx} className="px-2 py-0.5 bg-[#E8F5F6] text-[#0E3B40] text-[11px] font-medium rounded-md">
              {service}
            </span>
          ))}
          {artisan.services.length > 3 && (
            <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 text-[11px] font-medium rounded-md">
              +{artisan.services.length - 3} more
            </span>
          )}
        </div>
      )}

      {artisan.tagline && (
        <p className="text-xs text-slate-600 italic mt-2.5 line-clamp-2">
          "{artisan.tagline}"
        </p>
      )}

      {showSelectButton && (
        <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] text-slate-500 uppercase font-semibold block tracking-wider">
              Match Fee (Escrow)
            </span>
            <span className="text-sm font-bold text-[#0E3B40]">
              ₦{(artisan.match_fee || 500).toLocaleString()}
            </span>
          </div>

          <button
            onClick={() => onSelect && onSelect(artisan)}
            className="btn-primary !min-h-[44px] px-4 py-2 text-sm"
          >
            <span>Select Artisan</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
