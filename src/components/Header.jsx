import React from 'react';
import { ArtivaLogo } from './ArtivaLogo';
import { useApp } from '../context/AppContext';
import { ArrowLeft, LogOut, Wallet } from 'lucide-react';
import { NotificationBell } from './NotificationBell';
import { LanguagePicker } from './LanguagePicker';
import { useScrolled } from './Reveal';

export function Header({ title, backTo, showLogo = true }) {
  const { currentScreen, navigateTo, userRole, currentUser, logout, t } = useApp();

  const scrolled = useScrolled();
  const canGoBack = backTo || (currentScreen !== 'client_dash' && currentScreen !== 'artisan_dash');

  return (
    <header className={`sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3 sm:px-4 py-2.5 transition-shadow duration-300 ${scrolled ? 'shadow-md' : 'shadow-xs'}`}>
      <div className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-shrink-0">
          {canGoBack ? (
            <button
              onClick={() => {
                if (backTo) navigateTo(backTo);
                else if (userRole === 'admin') navigateTo('admin_dash');
                else if (userRole === 'artisan') navigateTo('artisan_dash');
                else navigateTo('client_dash');
              }}
              className="touch-target rounded-full p-2 text-[#0E3B40] hover:bg-slate-100 btn-press"
              aria-label={t('common.back')}
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.5]" />
            </button>
          ) : null}

          {showLogo ? (
            <button
              type="button"
              aria-label="Artiva home"
              className="min-h-[44px] flex items-center flex-shrink-0 rounded-xl"
              onClick={() => {
                if (userRole === 'artisan') navigateTo('artisan_dash');
                else if (userRole === 'client') navigateTo('client_dash');
                else if (userRole === 'admin') navigateTo('admin_dash');
                else navigateTo('home');
              }}
            >
              <ArtivaLogo size="sm" showWordmark={true} wordmarkClassName="max-[429px]:hidden" />
            </button>
          ) : title ? (
            <h1 className="text-lg font-bold text-[#0E3B40] font-['Outfit',sans-serif] truncate">
              {title}
            </h1>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0 min-w-0">
          <LanguagePicker compact />
          {currentUser && (
            <div className="flex items-center gap-1 flex-shrink-0">
              {userRole !== 'admin' && (
                <button
                  onClick={() => navigateTo('wallet')}
                  className="touch-target text-[#0E3B40] hover:text-[#147A84] rounded-full hover:bg-slate-100 transition-colors"
                  title={t('dashboard.walletCredit')}
                  aria-label={t('dashboard.walletCredit')}
                >
                  <Wallet className="w-4 h-4" />
                </button>
              )}
              <NotificationBell />
              <span className={`hidden min-[430px]:inline-flex text-[11px] font-extrabold uppercase tracking-wider px-2 py-1 rounded-full whitespace-nowrap flex-shrink-0 ${
                userRole === 'admin' 
                  ? 'bg-purple-100 text-purple-800' 
                  : userRole === 'artisan'
                  ? 'bg-[#E8F5F6] text-[#147A84]'
                  : 'bg-[#F5B700] text-[#0E3B40]'
              }`}>
                {userRole}
              </span>

              <button
                onClick={logout}
                className="touch-target text-slate-600 hover:text-red-700 rounded-full hover:bg-slate-100 transition-colors"
                title={t('common.logout')}
                aria-label={t('common.logout')}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
