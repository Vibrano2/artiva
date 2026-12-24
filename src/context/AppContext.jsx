import React, { createContext, useCallback, useContext, useMemo, useState, useEffect } from 'react';
import { ApiService } from '../services';
import { auth } from '../config/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LANGUAGE_STORAGE_KEY, detectLanguage, formatCurrency, formatDate,
  formatDateTime, formatNumber, isSupportedLanguage, makeTranslator,
} from '../i18n';

const AppContext = createContext();

const screenPaths = {
  home: '/',
  find_artisans: '/find-artisans',
  public_directory: '/artisans',
  catalogue: '/catalogue',
  artisan_public_profile: '/my-public-profile',
  how_it_works: '/how-it-works',
  become_artisan: '/become-an-artisan',
  jobs_board: '/jobs',
  about_us: '/about',
  login: '/login',
  signup: '/signup',
  help_center: '/help-center',
  support: '/support',
  organizations: '/organizations',
  safety: '/safety-security',
  guarantee: '/guarantee',
  artisan_academy: '/academy',
  safety_centre: '/safety-centre',
  terms: '/terms',
  privacy: '/privacy',
};

const pathScreens = Object.fromEntries(
  Object.entries(screenPaths).map(([screen, path]) => [path, screen])
);

/**
 * Dynamic public routes (SEO pages, reachable without login):
 * /artisan/:slug, /services/:trade/:city, /catalogue/:slug.
 */
export function parseRoute(pathname) {
  const parts = pathname.split('/').filter(Boolean).map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  if (parts.length === 2 && parts[0] === 'artisan') {
    return { screen: 'public_artisan_profile', params: { slug: parts[1] } };
  }
  if (parts.length === 3 && parts[0] === 'services') {
    return { screen: 'service_landing', params: { trade: parts[1], city: parts[2] } };
  }
  if (parts.length === 2 && parts[0] === 'catalogue') {
    return { screen: 'catalogue', params: { slug: parts[1] } };
  }
  if (parts.length === 2 && parts[0] === 'job-status') {
    return { screen: 'shared_job_status', params: { token: parts[1] } };
  }
  if (parts.length === 2 && parts[0] === 'help-center') {
    return { screen: 'help_center', params: { slug: parts[1] } };
  }
  if (parts.length === 3 && parts[0] === 'support' && parts[1] === 'ticket') {
    return { screen: 'support_ticket', params: { token: parts[2] } };
  }
  if (parts.length === 2 && parts[0] === 'org-invite') {
    return { screen: 'org_invite', params: { token: parts[1] } };
  }
  return { screen: pathScreens[pathname] || 'home', params: {} };
}

const screenMetadata = {
  home: {
    title: 'Artiva | Reviewed Local Artisan Profiles in Life Camp Abuja',
    description: 'Connect with identity-reviewed local artisan profiles in Life Camp and coordinate protected job payments.'
  },
  find_artisans: {
    title: 'Find Approved Artisan Profiles in Abuja | Artiva',
    description: 'Browse identity-reviewed plumbers, electricians, carpenters, and technicians available for hire in Abuja.'
  },
  how_it_works: {
    title: 'How Artiva Works | Artiva',
    description: 'Learn how Artiva connects clients and approved artisans and tracks job-specific payments.'
  },
  become_artisan: {
    title: 'Become an Artisan — Grow Your Trade Business | Artiva',
    description: 'Join Artiva as a skilled artisan and receive direct local job opportunities with protected payments.'
  },
  jobs_board: {
    title: 'Jobs & Requests | Artiva',
    description: 'Explore active repair and maintenance job requests from homeowners in your area.'
  },
  about_us: {
    title: 'About Us — 25 Years Contracting Experience | Artiva',
    description: 'Discover how Artiva was founded to bring trust, safety, and escrow reliability to home-repair services across Nigeria.'
  },
  login: {
    title: 'Log In | Artiva',
    description: 'Sign in to your Artiva account with your phone number and secure verification code.'
  },
  signup: {
    title: 'Sign Up | Artiva',
    description: 'Create an Artiva client account or apply as an artisan to manage local service jobs.'
  },
  help_center: {
    title: 'Help Centre | Artiva Support',
    description: 'Find answers about escrow, disputes, safety, payments, quotes and verification on Artiva.'
  },
  artisan_academy: {
    title: 'Artisan Academy | Artiva',
    description: 'Onboarding checklist and Artiva internal training modules for artisans.'
  },
  guarantee: {
    title: 'Guarantee Fund | Artiva',
    description: 'Whether the Artiva guarantee fund is active, the levy, per-job cap, claim window and exclusions.'
  },
  support: {
    title: 'Contact Support | Artiva',
    description: 'Open a support ticket and track replies from the Artiva team.'
  },
  safety: {
    title: 'Safety & Security Safeguards | Artiva',
    description: 'Learn about identity evidence review, in-app messaging, and job-payment safeguards.'
  },
  terms: {
    title: 'Terms of Service | Artiva',
    description: 'Read the Artiva Terms of Service for clients and artisans using our marketplace.'
  },
  privacy: {
    title: 'Privacy Policy | Artiva',
    description: 'Read how Artiva protects your personal information, NDPR compliance, and data privacy.'
  },
  client_dash: {
    title: 'Client Dashboard | Artiva',
    description: 'Manage your active jobs, explore artisans, and view matches on your client dashboard.'
  },
  artisan_dash: {
    title: 'Artisan Dashboard | Artiva',
    description: 'Manage incoming job leads, earnings, reputation score, and availability.'
  },
  post_job: {
    title: 'Post a Job Request | Artiva',
    description: 'Post your repair or maintenance job in 60 seconds to get matched with top-rated nearby artisans.'
  },
  match_list: {
    title: 'Matched Artisans | Artiva',
    description: 'Review ranked, approved artisan profiles matched to your job request.'
  },
  checkout: {
    title: 'Job Payment Checkout | Artiva',
    description: 'Initialize the selected job payment through Paystack.'
  },
  chat_screen: {
    title: 'Job Chat & Messaging | Artiva',
    description: 'Communicate directly with the approved artisan assigned to your job.'
  },
  live_tracking: {
    title: 'Artisan Arrival Status | Artiva',
    description: 'See whether your artisan is awaiting departure, on the way, or has arrived.'
  },
  client_quotes: {
    title: 'Compare Quotes | Artiva',
    description: 'Compare sealed artisan quotes for your job and accept the one that fits.'
  },
  artisan_quotes: {
    title: 'Quote Invitations | Artiva',
    description: 'Jobs you are invited to quote on, with sealed pricing.'
  },
  public_directory: {
    title: 'Verified Artisans | Artiva',
    description: 'Browse verified local artisans on Artiva — ratings, completed jobs and protected escrow payment.'
  },
  catalogue: {
    title: 'Fixed-Price Services | Artiva',
    description: 'Book fixed-price home services on Artiva with protected escrow payment.'
  },
  artisan_public_profile: {
    title: 'My Public Profile | Artiva',
    description: 'Share your verified Artiva profile link and get hired directly.'
  },
  not_found: {
    title: 'Page Not Found (404) | Artiva',
    description: 'The requested page could not be found. Return to Artiva home.'
  }
};

export function AppProvider({ children }) {
  const [currentScreen, setCurrentScreen] = useState(
    () => parseRoute(window.location.pathname).screen,
  );
  const [routeParams, setRouteParams] = useState(
    () => parseRoute(window.location.pathname).params,
  );
  const [currentUser, setCurrentUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [userRole, setUserRole] = useState('client');
  const [activeJob, setActiveJob] = useState(null);
  const [activeArtisan, setActiveArtisan] = useState(null);
  const [activeMatchId, setActiveMatchId] = useState(null);
  const [postJobInitialTrade, setPostJobInitialTrade] = useState(null);
  // Organisation context: null = personal. Persisted per device; the
  // server still enforces membership/role on every org request.
  const [activeOrgId, setActiveOrgIdState] = useState(() => {
    try { return window.localStorage.getItem('artiva_active_org_id') || null; } catch { return null; }
  });
  const setActiveOrgId = useCallback((orgId) => {
    setActiveOrgIdState(orgId || null);
    try {
      if (orgId) window.localStorage.setItem('artiva_active_org_id', orgId);
      else window.localStorage.removeItem('artiva_active_org_id');
    } catch { /* storage unavailable */ }
  }, []);
  const [isOffline, setIsOffline] = useState(() => navigator.onLine === false);
  const [toast, setToast] = useState(null);
  const [language, setLanguageState] = useState(
    () => detectLanguage(window.localStorage, window.navigator?.language),
  );

  useEffect(() => {
    // Capture a referral share-link code (?ref=ART-...) for signup
    // attribution, then strip it from the URL.
    try {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref');
      if (ref) {
        window.localStorage.setItem('artiva_referral_code', ref.trim().toUpperCase());
        params.delete('ref');
        const query = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
      }
    } catch { /* storage unavailable; referral simply won't attribute */ }
    ApiService.init();
    return onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setCurrentUser(null);
        setUserRole('client');
        setAuthReady(true);
        return;
      }
      try {
        const user = await ApiService.getMe();
        setCurrentUser(user);
        setUserRole(user.role);
        // Language: an explicit stored choice on this device wins and is
        // synced to the profile; otherwise adopt the profile language.
        let stored = null;
        try { stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY); } catch { /* ignore */ }
        if (isSupportedLanguage(stored)) {
          if (user.language !== stored) {
            ApiService.setLanguage(stored).catch(() => { /* retried on next change */ });
          }
        } else if (isSupportedLanguage(user.language)) {
          setLanguageState(user.language);
          try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, user.language); } catch { /* ignore */ }
        }
      } catch {
        setCurrentUser(null);
        setUserRole('client');
      } finally {
        setAuthReady(true);
      }
    });
  }, []);

  useEffect(() => {
    // Dynamic public pages set their own title/meta from loaded data.
    if (['public_artisan_profile', 'service_landing'].includes(currentScreen)) return;
    const meta = screenMetadata[currentScreen] || screenMetadata.home;
    document.title = meta.title;
    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.name = 'description';
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute('content', meta.description);
  }, [currentScreen]);

  useEffect(() => {
    const handlePopState = () => {
      const route = parseRoute(window.location.pathname);
      setRouteParams(route.params);
      setCurrentScreen(route.screen);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const showToast = (message, type = 'info') => {
    setToast({ message, type, id: Date.now() });
    setTimeout(() => setToast(null), 3500);
  };

  const navigateTo = (screen, params = {}) => {
    if (params.job) setActiveJob(params.job);
    if (params.artisan) setActiveArtisan(params.artisan);
    if (params.matchId) setActiveMatchId(params.matchId);
    if (params.initialTrade) setPostJobInitialTrade(params.initialTrade);
    setRouteParams(params.routeParams || {});
    setCurrentScreen(screen);
    const path = params.path || screenPaths[screen];
    if (path && window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const logout = async () => {
    setCurrentUser(null);
    setUserRole('client');
    setActiveJob(null);
    setActiveArtisan(null);
    setActiveMatchId(null);
    setPostJobInitialTrade(null);
    setActiveOrgId(null);
    setCurrentScreen('onboarding');
    try {
      await ApiService.logout();
    } catch {
      // Local state is still cleared when Firebase sign-out is unavailable.
    }
    showToast('Logged out successfully', 'info');
  };

  useEffect(() => {
    let inactivityTimer;

    const resetTimer = () => {
      clearTimeout(inactivityTimer);
      localStorage.setItem('artiva_last_activity', Date.now().toString());
      if (currentUser) {
        inactivityTimer = setTimeout(() => {
          logout();
          showToast('Session expired due to inactivity', 'warning');
        }, 30 * 60 * 1000); // 30 minutes
      }
    };

    if (currentUser) {
      const lastActivity = localStorage.getItem('artiva_last_activity');
      if (lastActivity && Date.now() - parseInt(lastActivity, 10) > 30 * 60 * 1000) {
        logout();
        showToast('Session expired', 'warning');
        return;
      }
      
      resetTimer();
      const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
      const handleActivity = () => resetTimer();
      events.forEach(event => document.addEventListener(event, handleActivity, { passive: true }));
      
      return () => {
        clearTimeout(inactivityTimer);
        events.forEach(event => document.removeEventListener(event, handleActivity));
      };
    }
  }, [currentUser]);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((code) => {
    if (!isSupportedLanguage(code)) return;
    setLanguageState(code);
    try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, code); } catch { /* ignore */ }
    // Persist to the profile too (best-effort; local choice already applied).
    if (auth.currentUser) ApiService.setLanguage(code).catch(() => { /* local only until next sign-in */ });
  }, []);

  const t = useMemo(() => makeTranslator(language), [language]);
  const formatters = useMemo(() => ({
    formatCurrency: (amount) => formatCurrency(language, amount),
    formatNumber: (value, options) => formatNumber(language, value, options),
    formatDate: (value, options) => formatDate(language, value, options),
    formatDateTime: (value) => formatDateTime(language, value),
  }), [language]);

  const value = {
    currentScreen,
    setCurrentScreen,
    routeParams,
    navigateTo,
    currentUser,
    setCurrentUser,
    authReady,
    userRole,
    setUserRole,
    activeJob,
    setActiveJob,
    activeArtisan,
    setActiveArtisan,
    activeMatchId,
    setActiveMatchId,
    postJobInitialTrade,
    setPostJobInitialTrade,
    activeOrgId,
    setActiveOrgId,
    isOffline,
    setIsOffline,
    toast,
    showToast,
    logout,
    language,
    setLanguage,
    t,
    ...formatters
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
