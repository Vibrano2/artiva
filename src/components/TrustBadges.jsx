import React from 'react';
import {
  BadgeCheck, Clock, Crown, GraduationCap, Heart, ShieldCheck, Star, Tag, Trophy, Zap,
} from 'lucide-react';

/**
 * Trust tier + badge chips. Data comes from the API (trust_tier /
 * trust_tier_label / trust_badges on artisan payloads); every chip's
 * tooltip states the exact criteria, and background-check copy always
 * says the check was recorded by an Artiva admin — no provider claim.
 */

export const TIER_OPTIONS = [
  { value: 'All', label: 'All tiers' },
  { value: 'verified', label: 'Verified' },
  { value: 'trusted', label: 'Trusted' },
  { value: 'top_pro', label: 'Top Pro' },
  { value: 'elite', label: 'Elite' },
];

const TIER_STYLES = {
  unverified: 'bg-slate-100 text-slate-600 border-slate-200',
  verified: 'bg-[#E8F5F6] text-[#0E5C63] border-[#147A84]/30',
  trusted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  top_pro: 'bg-amber-50 text-amber-900 border-amber-300',
  elite: 'bg-purple-50 text-purple-900 border-purple-300',
};

const TIER_ICONS = {
  unverified: ShieldCheck,
  verified: BadgeCheck,
  trusted: ShieldCheck,
  top_pro: Trophy,
  elite: Crown,
};

const BADGE_ICONS = {
  id_verified: BadgeCheck,
  background_checked: ShieldCheck,
  fast_responder: Zap,
  client_favourite: Heart,
  catalogue_pro: Tag,
  highly_rated: Star,
  on_time: Clock,
  academy_certified: GraduationCap,
};

export function tierOf(artisan) {
  return artisan?.trust_tier || artisan?.trustTier || null;
}

export function TierChip({ artisan, tier, label, className = '' }) {
  const value = tier || tierOf(artisan);
  if (!value || value === 'unverified') return null;
  const text = label || artisan?.trust_tier_label
    || TIER_OPTIONS.find((o) => o.value === value)?.label || value;
  const Icon = TIER_ICONS[value] || ShieldCheck;
  return (
    <span
      title={`${text} trust tier — earned from completed jobs, ratings and dispute record on Artiva.`}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold uppercase tracking-wide ${TIER_STYLES[value] || TIER_STYLES.verified} ${className}`}
    >
      <Icon className="w-3 h-3" />
      {text}
    </span>
  );
}

export function BadgeChips({ artisan, badges, max = 4, className = '' }) {
  const list = badges || artisan?.trust_badges || artisan?.trustBadges || [];
  if (!Array.isArray(list) || !list.length) return null;
  const shown = list.slice(0, max);
  const extra = list.length - shown.length;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {shown.map((badge) => {
        const Icon = BADGE_ICONS[badge.id] || BadgeCheck;
        return (
          <span
            key={badge.id}
            title={badge.criteria || badge.label}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white text-slate-700 border border-slate-200 text-[10px] font-bold"
          >
            <Icon className="w-3 h-3 text-[#147A84]" />
            {badge.label}
          </span>
        );
      })}
      {extra > 0 && (
        <span
          title={list.slice(max).map((b) => b.label).join(', ')}
          className="px-1.5 py-0.5 rounded-lg bg-slate-100 text-slate-500 text-[10px] font-bold"
        >
          +{extra}
        </span>
      )}
    </span>
  );
}

/** Tier chip + badge chips in one row (cards, quotes, match list). */
export function TrustChips({ artisan, maxBadges = 3, className = '' }) {
  const badges = artisan?.trust_badges || artisan?.trustBadges || [];
  if (!tierOf(artisan) && !badges.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <TierChip artisan={artisan} />
      <BadgeChips artisan={artisan} max={maxBadges} />
    </div>
  );
}
