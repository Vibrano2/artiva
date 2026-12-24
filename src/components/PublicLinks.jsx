import React from 'react';
import { useApp } from '../context/AppContext';

const LINKS = [
  ['public_directory', '/artisans', 'Verified artisans'],
  ['catalogue', '/catalogue', 'Fixed-price services'],
  ['find_artisans', '/find-artisans', 'Find artisans'],
  ['how_it_works', '/how-it-works', 'How it works'],
  ['become_artisan', '/become-an-artisan', 'Become an artisan'],
  ['safety', '/safety-security', 'Safety & security'],
  ['guarantee', '/guarantee', 'Guarantee'],
  ['help_center', '/help-center', 'Help centre'],
];

/** Contextual internal links between public pages (no orphans). */
export function PublicLinks({ exclude = null, dark = false }) {
  const { navigateTo } = useApp();
  return (
    <nav aria-label="Explore Artiva" className="max-w-5xl mx-auto px-4 sm:px-6 pb-12">
      <h2 className={`text-sm font-bold mb-3 ${dark ? 'text-white' : 'text-[#0E3B40]'}`}>Explore Artiva</h2>
      <ul className="flex flex-wrap gap-2">
        {LINKS.filter(([screen]) => screen !== exclude).map(([screen, path, label]) => (
          <li key={screen}>
            <a
              href={path}
              onClick={(e) => { e.preventDefault(); navigateTo(screen); }}
              className="inline-flex items-center min-h-[44px] px-4 py-2 rounded-full bg-white border border-slate-200 text-sm font-semibold text-[#0E5C63] hover:border-[#147A84] transition-colors"
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
