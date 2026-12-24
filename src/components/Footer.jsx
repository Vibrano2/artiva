import React from 'react';
import { ArtivaLogo } from './ArtivaLogo';
import { useApp } from '../context/AppContext';
import { LifeBuoy, MapPin } from 'lucide-react';

export function Footer() {
  const { navigateTo, setUserRole, t } = useApp();

  return (
    <footer className="bg-dark-footer text-muted border-t border-[#161f2d] pt-16 pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <div className="cursor-pointer" onClick={() => navigateTo('home')}>
              <ArtivaLogo size="md" showWordmark={true} lightMode={true} />
            </div>
            <p className="text-[13px] text-muted max-w-sm leading-relaxed">
              {t('nav.tagline')}
            </p>
          </div>

          <div className="space-y-4">
            <h4 className="text-sm font-semibold text-white font-sans">
              {t('nav.quickLinks')}
            </h4>
            <ul className="space-y-3 text-[13px] text-muted">
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('home'); }} className="hover:text-white transition-colors">{t('nav.home')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('find_artisans'); }} className="hover:text-white transition-colors">{t('nav.findArtisans')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('how_it_works'); }} className="hover:text-white transition-colors">{t('nav.howItWorks')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('become_artisan'); }} className="hover:text-white transition-colors">{t('nav.becomeArtisan')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('jobs_board'); }} className="hover:text-white transition-colors">{t('nav.myJobs')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('about_us'); }} className="hover:text-white transition-colors">{t('nav.about')}</a></li>
            </ul>
          </div>

          <div className="space-y-4">
            <h4 className="text-sm font-semibold text-white font-sans">
              {t('nav.forArtisans')}
            </h4>
            <ul className="space-y-3 text-[13px] text-muted">
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('how_it_works'); }} className="hover:text-white transition-colors">{t('nav.howItWorks')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('become_artisan'); }} className="hover:text-white transition-colors">{t('nav.becomeArtisan')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('help_center'); }} className="hover:text-white transition-colors">{t('nav.help')}</a></li>
            </ul>
          </div>

          <div className="space-y-4">
            <h4 className="text-sm font-semibold text-white font-sans">
              {t('nav.forClients')}
            </h4>
            <ul className="space-y-3 text-[13px] text-muted">
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('how_it_works'); }} className="hover:text-white transition-colors">{t('nav.howItWorks')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('safety'); }} className="hover:text-white transition-colors">{t('nav.safety')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('guarantee'); }} className="hover:text-white transition-colors">{t('guarantee.title')}</a></li>
              <li><a href="#" onClick={(e) => { e.preventDefault(); navigateTo('help_center'); }} className="hover:text-white transition-colors">{t('nav.help')}</a></li>
            </ul>
          </div>

          <div className="lg:col-span-1 space-y-4">
            <h4 className="text-sm font-semibold text-white font-sans">
              {t('nav.contact')}
            </h4>
            <ul className="space-y-3 text-[13px] text-muted">
              <li className="flex items-center gap-3">
                <LifeBuoy className="w-4 h-4 text-[#16858F] flex-shrink-0" />
                <a href="#" onClick={(e) => { e.preventDefault(); navigateTo('support'); }} className="hover:text-white transition-colors">
                  {t('support.contactSupport')}
                </a>
              </li>
              <li className="flex items-center gap-3">
                <MapPin className="w-4 h-4 text-[#16858F] flex-shrink-0" />
                <span>Life Camp, Abuja, Nigeria</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-[#161f2d] flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-muted">
          <p>© {new Date().getFullYear()} Artiva. All rights reserved.</p>
          
          <div className="flex items-center gap-6">
            <a href="#" onClick={(e) => { e.preventDefault(); navigateTo('terms'); }} className="hover:text-white transition-colors">{t('nav.terms')}</a>
            <a href="#" onClick={(e) => { e.preventDefault(); navigateTo('privacy'); }} className="hover:text-white transition-colors">{t('nav.privacy')}</a>
            <a href="#" onClick={(e) => { e.preventDefault(); setUserRole('client'); navigateTo('login'); }} className="hover:text-white transition-colors">Admin Login</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
