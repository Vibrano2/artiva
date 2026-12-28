import React from 'react';
import { Navbar } from '../components/Navbar';
import { Footer } from '../components/Footer';
import { PublicLinks } from '../components/PublicLinks';
import { useApp } from '../context/AppContext';
import { Reveal } from '../components/Reveal';
import { ArrowRight, BadgeCheck, FilePenLine, HardHat, LockKeyhole, ShieldCheck, Sparkles, Tag, UsersRound, Wallet } from 'lucide-react';

export function HomeScreen() {
  const { navigateTo, setUserRole, currentUser, t } = useApp();

  return (
    <div className="artiva-dark-canvas min-h-screen flex flex-col justify-between text-[#e0e2e4] relative overflow-hidden">
      <Navbar activeTab="home" />

      <main className="flex-1">
        <section className="relative w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-16 sm:pt-20 lg:pt-24 lg:pb-20 flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-12">
          <div className="w-full lg:w-1/2 space-y-8 z-10 motion-stagger">
            <div className="space-y-4">
              <p className="eyebrow text-[#16D4C6]">
                {t('home.eyebrow')}
              </p>
              <h1 className="text-4xl sm:text-5xl lg:text-[50px] font-extrabold font-sans tracking-tight leading-[1.1] text-white">
{t('home.title')}
              </h1>
            </div>
            
            <p className="text-lg text-slate-300 max-w-lg leading-relaxed">
              {t('home.subtitle')}
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-4 pt-2">
              <button
                onClick={() => {
                  if (currentUser) {
                    navigateTo('find_artisans');
                  } else {
                    setUserRole('client');
                    navigateTo('signup');
                  }
                }}
                className="btn-primary w-full sm:w-auto sm:min-w-[211px]"
              >
                <span>{t('home.findArtisan')}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                onClick={() => {
                  setUserRole('artisan');
                  navigateTo('artisan_signup');
                }}
                className="btn-outline-gold w-full sm:w-auto sm:min-w-[194px]"
              >
                <HardHat className="w-4 h-4 text-[#F5B700]" />
                <span>{t('home.imArtisan')}</span>
              </button>
            </div>

            <button
              onClick={() => navigateTo('post_job', { routeParams: { helper: '1' } })}
              className="flex items-start gap-2 text-left btn-press min-h-[44px] py-1"
            >
              <Sparkles className="w-4 h-4 mt-0.5 flex-shrink-0 text-[#16D4C6]" />
              <span>
                <span className="block text-sm font-semibold text-[#16D4C6] hover:text-white transition-colors">
                  {t('jobHelper.describeProblem')}
                </span>
                <span className="block text-xs text-slate-300 leading-relaxed max-w-md">
                  {t('jobHelper.entryHint')}
                </span>
              </span>
            </button>

            <button
              onClick={() => navigateTo('catalogue')}
              className="flex items-center gap-2 min-h-[44px] text-sm font-semibold text-[#16D4C6] hover:text-white transition-colors btn-press"
            >
              <Tag className="w-4 h-4" />
              <span>{t('home.browseFixed')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-5 pt-5">
              <div className="flex items-start gap-3">
                <ShieldCheck aria-hidden="true" className="w-5 h-5 mt-0.5 flex-shrink-0 text-[#16D4C6]" strokeWidth={1.75} />
                <div className="text-left">
                  <h2 className="text-sm font-semibold text-white">{t('home.verified')}</h2>
                  <p className="text-xs text-slate-300">{t('home.identityReviewed')}</p>
                </div>
              </div>
              <div className="hidden sm:block w-px h-8 bg-[#2b3340]"></div>
              <div className="flex items-start gap-3">
                <LockKeyhole aria-hidden="true" className="w-5 h-5 mt-0.5 flex-shrink-0 text-[#16D4C6]" strokeWidth={1.75} />
                <div className="text-left">
                  <h2 className="text-sm font-semibold text-white">{t('home.protectedPayment')}</h2>
                  <p className="text-xs text-slate-300">{t('chat.heldInEscrow')}</p>
                </div>
              </div>
              <div className="hidden sm:block w-px h-8 bg-[#2b3340]"></div>
              <div className="flex items-start gap-3">
                <Tag aria-hidden="true" className="w-5 h-5 mt-0.5 flex-shrink-0 text-[#16D4C6]" strokeWidth={1.75} />
                <div className="text-left">
                  <h2 className="text-sm font-semibold text-white">{t('home.fairPricing')}</h2>
                  <p className="text-xs text-slate-300">{t('home.noHiddenFees')}</p>
                </div>
              </div>
            </div>
          </div>

          <div className="w-full lg:w-1/2 z-10">
            <div className="rounded-3xl border border-[#147A84]/40 bg-[#0A2027] p-6 sm:p-8 shadow-2xl">
              <p className="eyebrow text-[#16D4C6]">{t('home.protectedPayment')}</p>
              <h2 className="mt-2 text-2xl font-extrabold text-white">{t('checkout.protectedNote')}</h2>
              <ol className="mt-6 space-y-5">
                {[
                  { Icon: FilePenLine, title: t('home.step1Title'), body: t('home.step1Body') },
                  { Icon: LockKeyhole, title: t('chat.heldInEscrow'), body: t('home.payoutNote') },
                  { Icon: BadgeCheck, title: t('home.step3Title'), body: t('home.step3Body') },
                ].map(({ Icon, title, body }, i) => (
                  <li key={title} className="flex gap-4">
                    <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-[#147A84] text-white">
                      <Icon aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
                    </span>
                    <span>
                      <span className="block text-[15px] font-bold text-white">{i + 1}. {title}</span>
                      <span className="mt-0.5 block text-sm leading-relaxed text-slate-300">{body}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <div className="mt-7 flex items-center gap-3 rounded-2xl bg-[#06151F] px-4 py-3.5">
                <Wallet aria-hidden="true" className="h-5 w-5 flex-shrink-0 text-[#F5B700]" strokeWidth={1.75} />
                <p className="text-sm text-slate-200">{t('home.noHiddenFees')}</p>
              </div>
            </div>
          </div>
        </section>

        <Reveal as="section" className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
          <div className="text-center space-y-3 mb-12">
            <h2 className="text-[23px] font-bold font-sans text-[#e0e2e4]">{t('home.howTitle')}</h2>
            <p className="text-sm text-slate-300">{t('home.howSubtitle')}</p>
          </div>

          <div className="relative">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-center md:text-left relative z-10 max-w-4xl mx-auto list-stagger">
              <div className="flex flex-col md:flex-row items-center md:items-start gap-4">
                <div className="w-[50px] h-[50px] rounded-xl border border-[#147A84] bg-dark-surface flex items-center justify-center flex-shrink-0">
                  <FilePenLine aria-hidden="true" strokeWidth={1.75} className="w-6 h-6 text-[#16D4C6]" />
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center justify-center md:justify-start gap-2 mb-1">
                    <span className="w-5 h-5 rounded-full bg-[#147A84] flex items-center justify-center text-[11px] font-bold text-white">1</span>
                    <h3 className="text-[14px] font-bold text-white">{t('home.step1Title')}</h3>
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {t('home.step1Body')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col md:flex-row items-center md:items-start gap-4">
                <div className="w-[50px] h-[50px] rounded-xl border border-[#147A84] bg-dark-surface flex items-center justify-center flex-shrink-0">
                  <UsersRound aria-hidden="true" strokeWidth={1.75} className="w-6 h-6 text-[#16D4C6]" />
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center justify-center md:justify-start gap-2 mb-1">
                    <span className="w-5 h-5 rounded-full bg-[#147A84] flex items-center justify-center text-[11px] font-bold text-white">2</span>
                    <h3 className="text-[14px] font-bold text-white">{t('home.step2Title')}</h3>
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {t('home.step2Body')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col md:flex-row items-center md:items-start gap-4">
                <div className="w-[50px] h-[50px] rounded-xl border border-[#147A84] bg-dark-surface flex items-center justify-center flex-shrink-0">
                  <ShieldCheck aria-hidden="true" strokeWidth={1.75} className="w-6 h-6 text-[#16D4C6]" />
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center justify-center md:justify-start gap-2 mb-1">
                    <span className="w-5 h-5 rounded-full bg-[#147A84] flex items-center justify-center text-[11px] font-bold text-white">3</span>
                    <h3 className="text-[14px] font-bold text-white">{t('home.step3Title')}</h3>
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {t('home.step3Body')}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-12 mx-auto w-full max-w-[676px] min-h-[57px] bg-dark-surface border border-[#147A84] rounded-[6px] p-4 flex items-center justify-center gap-4 shadow-xs">
            <div className="w-8 h-8 rounded-full bg-dark-bg flex items-center justify-center flex-shrink-0">
              <LockKeyhole aria-hidden="true" strokeWidth={1.75} className="w-4 h-4 text-[#16D4C6]" />
            </div>
            <div className="text-center sm:text-left">
              <p className="text-sm text-slate-300">
                <span className="text-[#c9cbcf] font-semibold block sm:inline mr-1">{t('checkout.protectedNote')}</span>
                {t('home.payoutNote')}
              </p>
            </div>
          </div>
        </Reveal>

        <Reveal as="section" className="w-full bg-dark-surface border-t border-b border-[#147A84]/30 py-24 px-4 sm:px-6 lg:px-8 text-center mt-12">
          <div className="max-w-2xl mx-auto space-y-6">
            <h2 className="text-3xl sm:text-4xl font-extrabold font-sans text-white">
              {t('home.skilledTitle')}
            </h2>
            <p className="text-base text-slate-300 leading-relaxed">
              {t('home.skilledBody')}
            </p>
            <div className="pt-4">
              <button
                onClick={() => navigateTo('become_artisan')}
                className="btn-primary px-8"
              >
                {t('nav.becomeArtisan')}
              </button>
            </div>
          </div>
        </Reveal>
      </main>

      <PublicLinks exclude="home" dark />
      <Footer />
    </div>
  );
}
