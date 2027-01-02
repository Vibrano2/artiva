import React, { createContext, useCallback, useContext, useMemo, useRef, useState, useEffect } from 'react';
import { ApiService } from '../services';
import { auth } from '../config/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LANGUAGE_STORAGE_KEY, detectLanguage, formatCurrency, formatDate,
  formatDateTime, formatNumber, isSupportedLanguage, loadLanguage, makeTranslator,
} from '../i18n';
import { pathScreens, screenPaths } from '../utils/siteRoutes';
import { applyRouteMeta } from '../utils/seo';
import { currentAdminHostKind } from '../utils/adminHost';

const AppContext = createContext();


/**
 * Dynamic public routes (SEO pages, reachable without login):
 * /artisan/:slug, /services/:trade/:city, /catalogue/:slug.
 */
function parseRoute(pathname) {
  // Admin subdomains land straight on the admin dashboard (login gate
  // renders when signed out); public pages never show on these hosts.
  if (currentAdminHostKind() && (pathname === '/' || pathname === '/login')) {
    return { screen: 'admin_dash', params: {} };
  }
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
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  // Unknown URLs are a real 404 screen, not a soft-404 home page.
  return { screen: pathScreens[normalized] || 'not_found', params: {} };
}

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
        try { window.localStorage.removeItem('artiva_cached_user'); } catch { /* ignore */ }
        setCurrentUser(null);
        setUserRole('client');
        setAuthReady(true);
        return;
      }
      const uid = firebaseUser.uid;
      const isStale = () => auth.currentUser?.uid !== uid;
      const applyUser = (user) => {
        setCurrentUser(user);
        try { const safeUser = { ...user }; delete safeUser.email; delete safeUser.phone; delete safeUser.phone_number; window.localStorage.setItem('artiva_cached_user', JSON.stringify(safeUser)); } catch { /* ignore */ }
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
      };
      try {
        try {
          const cached = JSON.parse(window.localStorage.getItem('artiva_cached_user') || 'null');
          if (cached?.uid === uid) applyUser(cached);
        } catch { /* ignore */ }
        let user;
        try {
          try {
            user = await ApiService.getMe();
          } catch (firstError) {
            if (firstError?.status !== 401) throw firstError;
            await firebaseUser.getIdToken(true);
            user = await ApiService.getMe();
          }
        } catch (error) {
          if (isStale()) return;
          // Fresh Firebase account whose backend profile has not been
          // created yet (sign-up sync still in flight, or never ran):
          // create/sync the client profile instead of treating the
          // signed-in user as signed out.
          if (error?.status === 403 && error?.code === 'ACCOUNT_SETUP_INCOMPLETE') {
            const token = await firebaseUser.getIdToken();
            if (isStale()) return;
            ({ user } = await ApiService.login(token));
          } else {
            throw error;
          }
        }
        if (isStale()) return;
        applyUser(user);
      } catch {
        if (isStale()) return;
        // Never sign out on a boot profile check. A slow network, token
        // refresh race or transient API 401 must not destroy a valid
        // persisted Firebase session on refresh. Cached profile above
        // keeps the user in; next API call retries with a fresh token.
      } finally {
        if (!isStale()) setAuthReady(true);
      }
    });
  }, []);

  useEffect(() => {
    // Per-route title/description/canonical/robots. Dynamic public
    // pages refine this from loaded data via setPageMeta.
    applyRouteMeta(currentScreen, routeParams);
  }, [currentScreen, routeParams]);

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
    try {
      window.localStorage.removeItem('artiva_cached_user');
      window.sessionStorage.removeItem('artiva_admin_mfa_token');
    } catch { /* ignore */ }
    setCurrentUser(null);
    setUserRole('client');
    setActiveJob(null);
    setActiveArtisan(null);
    setActiveMatchId(null);
    setPostJobInitialTrade(null);
    setActiveOrgId(null);
    setCurrentScreen('home');
    if (window.location.pathname !== '/') window.history.pushState({}, '', '/');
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
      // A fresh sign-in (or a restored session) is activity. Never log
      // out on a stale timestamp left by a previous session: that
      // signed the user straight back out after a successful login
      // whenever their last visit was over 30 minutes ago. The timer
      // below still enforces 30 minutes of inactivity while signed in.
      resetTimer();
      const events = ['mousedown', 'keydown', 'touchstart']; // scroll alone is not activity (audit Medium)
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

  const [messagesVersion, setMessagesVersion] = useState(0);
  useEffect(() => {
    document.documentElement.lang = language;
    let cancelled = false;
    loadLanguage(language).then(() => {
      if (!cancelled) setMessagesVersion((version) => version + 1);
    });
    return () => { cancelled = true; };
  }, [language]);

  const setLanguage = useCallback((code) => {
    if (!isSupportedLanguage(code)) return;
    setLanguageState(code);
    try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, code); } catch { /* ignore */ }
    // Persist to the profile too (best-effort; local choice already applied).
    if (auth.currentUser) ApiService.setLanguage(code).catch(() => { /* local only until next sign-in */ });
  }, []);

  const t = useMemo(() => makeTranslator(language), [language, messagesVersion]);

  // A 401 from any API call while we believe the user is signed in means
  // the persisted Firebase session is stale (expired/revoked, or issued
  // by an old project). Clear it once and send the user to sign in with
  // friendly copy, never leave them on a dashboard erroring per-call.
  const currentUserRef = useRef(null);
  currentUserRef.current = currentUser;
  const authExpiredHandledRef = useRef(false);
  useEffect(() => {
    const onAuthExpired = () => {
      if (!currentUserRef.current || authExpiredHandledRef.current) return;
      authExpiredHandledRef.current = true;
      setCurrentUser(null);
      setUserRole('client');
      setActiveJob(null);
      setActiveArtisan(null);
      setCurrentScreen('login');
      try { window.history.pushState({}, '', '/login'); } catch { /* ignore */ }
      ApiService.logout().catch(() => { /* local state already cleared */ });
      showToast(t('common.sessionExpired'), 'warning');
      setTimeout(() => { authExpiredHandledRef.current = false; }, 5000);
    };
    window.addEventListener('artiva:auth-expired', onAuthExpired);
    return () => window.removeEventListener('artiva:auth-expired', onAuthExpired);
  }, [t]);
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
