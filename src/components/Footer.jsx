import React from 'react';
import { ArtivaLogo } from './ArtivaLogo';
import { useApp } from '../context/AppContext';
import { LifeBuoy, MapPin } from 'lucide-react';
import { OPEN_CONSENT_EVENT } from '../utils/consent';

/**
 * Footer links are real anchor hrefs so crawlers and no-JS users
 * can follow them; clicks still route inside the SPA. Every public
 * indexable page is linked here (no orphan public pages).
 */
export function Footer() {
  const { navigateTo, t } = useApp();

  const link = (screen, path, label) => (
    <a
      href={path}
      onClick={(e) => { e.preventDefault(); navigateTo(screen); }}
      className="inline-flex items-center min-h-[44px] hover:text-white transition-colors"
    >
      {label}
    </a>
  );

  return (
    <footer className="bg-dark-footer text-[#CBD5E1] border-t border-[#161f2d] pt-16 pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <a href="/" onClick={(e) => { e.preventDefault(); navigateTo('home'); }} aria-label="Artiva home" className="inline-flex items-center min-h-[44px]">
              <ArtivaLogo size="md" showWordmark={true} lightMode={true} />
            </a>
            <p className="text-[13px] text-[#CBD5E1] max-w-sm leading-relaxed">
              {t('nav.tagline')}
            </p>
          </div>

          <nav aria-label={t('nav.quickLinks')} className="space-y-4">
            <h2 className="text-sm font-semibold text-white font-sans">{t('nav.quickLinks')}</h2>
            <ul className="text-[13px]">
              <li>{link('home', '/', t('nav.home'))}</li>
              <li>{link('find_artisans', '/find-artisans', t('nav.findArtisans'))}</li>
              <li>{link('public_directory', '/artisans', 'Verified artisans')}</li>
              <li>{link('catalogue', '/catalogue', 'Fixed-price services')}</li>
              <li>{link('how_it_works', '/how-it-works', t('nav.howItWorks'))}</li>
              <li>{link('become_artisan', '/become-an-artisan', t('nav.becomeArtisan'))}</li>
              <li>{link('about_us', '/about', t('nav.about'))}</li>
            </ul>
          </nav>

          <nav aria-label={t('nav.forArtisans')} className="space-y-4">
            <h2 className="text-sm font-semibold text-white font-sans">{t('nav.forArtisans')}</h2>
            <ul className="text-[13px]">
              <li>{link('how_it_works', '/how-it-works', t('nav.howItWorks'))}</li>
              <li>{link('become_artisan', '/become-an-artisan', t('nav.becomeArtisan'))}</li>
              <li>{link('help_center', '/help-center', t('nav.help'))}</li>
            </ul>
          </nav>

          <nav aria-label={t('nav.forClients')} className="space-y-4">
            <h2 className="text-sm font-semibold text-white font-sans">{t('nav.forClients')}</h2>
            <ul className="text-[13px]">
              <li>{link('how_it_works', '/how-it-works', t('nav.howItWorks'))}</li>
              <li>{link('safety', '/safety-security', t('nav.safety'))}</li>
              <li>{link('guarantee', '/guarantee', t('guarantee.title'))}</li>
              <li>{link('help_center', '/help-center', t('nav.help'))}</li>
            </ul>
          </nav>

          <div className="lg:col-span-1 space-y-4">
            <h2 className="text-sm font-semibold text-white font-sans">{t('nav.contact')}</h2>
            <ul className="text-[13px]">
              <li className="flex items-center gap-3">
                <LifeBuoy className="w-4 h-4 text-[#16D4C6] flex-shrink-0" aria-hidden="true" />
                {link('support', '/support', t('support.contactSupport'))}
              </li>
              <li className="flex items-center gap-3 min-h-[44px]">
                <MapPin className="w-4 h-4 text-[#16D4C6] flex-shrink-0" aria-hidden="true" />
                <span>Nigeria, starting in Life Camp, Abuja</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-[#161f2d] flex flex-col sm:flex-row items-center justify-between gap-4 text-[13px] text-[#CBD5E1]">
          <p>© {new Date().getFullYear()} Artiva. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-x-6">
            {link('terms', '/terms', t('nav.terms'))}
            {link('privacy', '/privacy', t('nav.privacy'))}
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CONSENT_EVENT))}
              className="inline-flex items-center min-h-[44px] hover:text-white transition-colors underline"
            >
              Privacy choices
            </button>
            {link('login', '/login', t('common.login'))}
          </div>
        </div>
      </div>
    </footer>
  );
}
