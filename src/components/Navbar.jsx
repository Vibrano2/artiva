import React, { useState } from 'react';
import { ArtivaLogo } from './ArtivaLogo';
import { useApp } from '../context/AppContext';
import { Menu, X } from 'lucide-react';
import { LanguagePicker } from './LanguagePicker';
import { useScrolled } from './Reveal';

export function Navbar({ activeTab = 'home' }) {
  const { navigateTo, currentUser, logout, userRole, t } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const scrolled = useScrolled();

  const navLinks = [
    { id: 'home', label: t('nav.home'), screen: 'home', path: '/' },
    { id: 'jobs', label: t('nav.myJobs'), screen: 'jobs', path: '/jobs' },
    { id: 'find', label: t('nav.findArtisans'), screen: 'find_artisans', path: '/find-artisans' },
    { id: 'how', label: t('nav.howItWorks'), screen: 'how_it_works', path: '/how-it-works' },
    { id: 'become', label: t('nav.becomeArtisan'), screen: 'become_artisan', path: '/become-an-artisan' },
    { id: 'about', label: t('nav.about'), screen: 'about_us', path: '/about' },
    { id: 'help', label: t('nav.help'), screen: 'help_center', path: '/help-center' },
  ];

  const handleNavClick = (screen) => {
    setMobileMenuOpen(false);
    if (screen === 'home') {
      if (userRole === 'artisan') navigateTo('artisan_dash');
      else if (currentUser) navigateTo('client_dash');
      else navigateTo('home');
    } else if (screen === 'jobs') {
      if (currentUser) {
        navigateTo(userRole === 'admin' ? 'admin_dash' : userRole === 'artisan' ? 'artisan_dash' : 'client_dash');
      } else {
        navigateTo('login');
      }
    } else {
      navigateTo(screen);
    }
  };

  return (
    <header className={`sticky top-0 z-50 bg-dark-bg/95 text-[#E5E7EB] transition-shadow duration-300 ${scrolled ? 'nav-scrolled' : ''}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[60px] flex items-center justify-between gap-4 border-b border-white/10">
        <a
          href="/"
          aria-label="Artiva home"
          className="flex items-center gap-2 flex-shrink-0 min-h-[44px]"
          onClick={(e) => { e.preventDefault(); handleNavClick('home'); }}
        >
          <ArtivaLogo size="md" showWordmark={true} lightMode={true} />
        </a>

        <nav className="hidden lg:flex items-center gap-6">
          {navLinks.map((link) => {
            const isActive = activeTab === link.id;
            return (
              <a
                key={link.id}
                href={link.path}
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => { e.preventDefault(); handleNavClick(link.screen); }}
                className={`nav-link ${isActive ? 'is-active' : ''} text-[13px] transition-colors btn-press inline-flex items-center min-h-[44px] ${
                  isActive
                    ? 'text-[#16D4C6] font-bold'
                    : 'text-[#E5E7EB] font-normal hover:text-white'
                }`}
              >
                {link.label}
              </a>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-4 flex-shrink-0">
          <LanguagePicker variant="dark" />
          {currentUser ? (
            <div className="flex items-center gap-3">
              {userRole !== 'admin' && (
                <button
                  onClick={() => navigateTo('wallet')}
                  className="min-h-[44px] px-4 py-2 border border-white/30 text-white text-sm font-bold rounded-xl hover:bg-white/10 transition-all btn-press"
                >
                  {t('dashboard.walletCredit')}
                </button>
              )}
              <button
                onClick={() => navigateTo(userRole === 'admin' ? 'admin_dash' : userRole === 'artisan' ? 'artisan_dash' : 'client_dash')}
                className="min-h-[44px] px-4 py-2 bg-[#147A84] text-white text-sm font-bold rounded-xl hover:bg-[#0E5C63] transition-all btn-press"
              >
                {t('common.dashboard')} ({userRole})
              </button>
              <button
                onClick={logout}
                className="min-h-[44px] px-2 text-sm text-slate-200 hover:text-white underline font-medium"
              >
                {t('common.logout')}
              </button>
            </div>
          ) : (
            <>
              <button
                onClick={() => navigateTo('login')}
                className="h-[44px] px-6 border border-[#E5E7EB] bg-transparent hover:bg-white/5 text-[#E5E7EB] text-[15px] font-normal rounded-lg flex items-center justify-center transition-all btn-press"
              >
                Log in
              </button>
              <button
                onClick={() => navigateTo('signup')}
                className="h-[44px] px-6 bg-[#147A84] hover:bg-[#0E5C63] text-white text-[15px] font-normal rounded-lg flex items-center justify-center transition-all btn-press"
              >
                Sign up
              </button>
            </>
          )}
        </div>

        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="lg:hidden p-2 min-w-[44px] min-h-[44px] text-white hover:bg-white/10 rounded-xl transition-colors btn-press"
          aria-label="Toggle Navigation Menu"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav"
        >
          {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {mobileMenuOpen && (
        <div id="mobile-nav" className="lg:hidden max-h-[calc(100dvh-64px)] overflow-y-auto bg-[#0E3B40] border-b border-white/10 px-4 pt-3 pb-6 space-y-3 mobile-menu-enter">
          <div className="flex flex-col space-y-1">
            <LanguagePicker variant="dark" className="self-start" />
            {navLinks.map((link) => (
              <a
                key={link.id}
                href={link.path}
                aria-current={activeTab === link.id ? 'page' : undefined}
                onClick={(e) => { e.preventDefault(); handleNavClick(link.screen); }}
                className={`block w-full text-left px-4 py-3 min-h-[44px] rounded-xl text-sm font-bold transition-colors ${
                  activeTab === link.id ? 'bg-[#147A84] text-white' : 'text-slate-200 hover:bg-white/5'
                }`}
              >
                {link.label}
              </a>
            ))}
          </div>

          <div className="pt-3 border-t border-white/10 flex flex-col gap-2">
            {!currentUser ? (
              <>
                <button
                  onClick={() => { setMobileMenuOpen(false); navigateTo('login'); }}
                  className="w-full py-3 border border-white/30 text-white font-bold text-sm rounded-xl text-center"
                >
                  {t('common.login')}
                </button>
                <button
                  onClick={() => { setMobileMenuOpen(false); navigateTo('signup'); }}
                  className="w-full py-3 bg-[#147A84] text-white font-extrabold text-sm rounded-xl text-center shadow-md"
                >
                  {t('common.signup')}
                </button>
              </>
            ) : (
              <>
                {userRole !== 'admin' && (
                  <button
                    onClick={() => { setMobileMenuOpen(false); navigateTo('wallet'); }}
                    className="w-full min-h-[44px] py-3 border border-white/30 text-white font-bold text-sm rounded-xl text-center"
                  >
                    {t('dashboard.walletCredit')}
                  </button>
                )}
                <button
                  onClick={() => { setMobileMenuOpen(false); navigateTo(userRole === 'admin' ? 'admin_dash' : userRole === 'artisan' ? 'artisan_dash' : 'client_dash'); }}
                  className="w-full min-h-[44px] py-3 bg-[#147A84] text-white font-extrabold text-sm rounded-xl text-center"
                >
                  {t('common.dashboard')}
                </button>
                <button
                  onClick={() => { setMobileMenuOpen(false); logout(); }}
                  className="w-full min-h-[44px] py-3 border border-white/30 text-white font-bold text-sm rounded-xl text-center"
                >
                  {t('common.logout')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
