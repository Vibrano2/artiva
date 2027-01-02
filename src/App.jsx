import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { HomeScreen } from './screens/HomeScreen';
import { NotFoundPage } from './screens/NotFoundPage';
import { AuthScreen } from './screens/AuthScreen';
import { LoginPage } from './screens/LoginPage';
import { SignUpPage } from './screens/SignUpPage';

const FindArtisansPage = lazy(() => import('./screens/FindArtisansPage').then((m) => ({ default: m.FindArtisansPage })));
const HowItWorksPage = lazy(() => import('./screens/HowItWorksPage').then((m) => ({ default: m.HowItWorksPage })));
const BecomeArtisanPage = lazy(() => import('./screens/BecomeArtisanPage').then((m) => ({ default: m.BecomeArtisanPage })));
const AboutUsPage = lazy(() => import('./screens/AboutUsPage').then((m) => ({ default: m.AboutUsPage })));
const HelpCenterPage = lazy(() => import('./screens/HelpCenterPage').then((m) => ({ default: m.HelpCenterPage })));
const SafetyPage = lazy(() => import('./screens/SafetyPage').then((m) => ({ default: m.SafetyPage })));
const LegalPage = lazy(() => import('./screens/LegalPage').then((m) => ({ default: m.LegalPage })));
const CatalogueScreen = lazy(() => import('./screens/CatalogueScreen').then((m) => ({ default: m.CatalogueScreen })));
const ArtisanDirectoryScreen = lazy(() => import('./screens/ArtisanDirectoryScreen').then((m) => ({ default: m.ArtisanDirectoryScreen })));
const ServiceLandingScreen = lazy(() => import('./screens/ServiceLandingScreen').then((m) => ({ default: m.ServiceLandingScreen })));
const PublicArtisanProfileScreen = lazy(() => import('./screens/PublicArtisanProfileScreen').then((m) => ({ default: m.PublicArtisanProfileScreen })));
const GuaranteePage = lazy(() => import('./screens/GuaranteePage').then((m) => ({ default: m.GuaranteePage })));
const SupportScreen = lazy(() => import('./screens/SupportScreen').then((m) => ({ default: m.SupportScreen })));
const UnsubscribePage = lazy(() => import('./screens/UnsubscribePage').then((m) => ({ default: m.UnsubscribePage })));

// Admin + authenticated/heavy screens are code-split per file:
// public visitors never download them (INP/bundle, checklist 18).
const ClientDashboardScreen = lazy(() => import('./screens/ClientDashboardScreen').then((m) => ({ default: m.ClientDashboardScreen })));
const PostJobScreen = lazy(() => import('./screens/PostJobScreen').then((m) => ({ default: m.PostJobScreen })));
const MatchListScreen = lazy(() => import('./screens/MatchListScreen').then((m) => ({ default: m.MatchListScreen })));
const PaystackCheckoutModal = lazy(() => import('./screens/PaystackCheckoutModal').then((m) => ({ default: m.PaystackCheckoutModal })));
const JobCompletionRatingModal = lazy(() => import('./screens/JobCompletionRatingModal').then((m) => ({ default: m.JobCompletionRatingModal })));
const LiveTrackingScreen = lazy(() => import('./screens/LiveTrackingScreen').then((m) => ({ default: m.LiveTrackingScreen })));
const ChatScreen = lazy(() => import('./screens/ChatScreen').then((m) => ({ default: m.ChatScreen })));
const ArtisanSignupScreen = lazy(() => import('./screens/ArtisanSignupScreen').then((m) => ({ default: m.ArtisanSignupScreen })));
const VerificationPendingScreen = lazy(() => import('./screens/VerificationPendingScreen').then((m) => ({ default: m.VerificationPendingScreen })));
const ArtisanDashboardScreen = lazy(() => import('./screens/ArtisanDashboardScreen').then((m) => ({ default: m.ArtisanDashboardScreen })));
const AdminQueueScreen = lazy(() => import('./screens/AdminQueueScreen').then((m) => ({ default: m.AdminQueueScreen })));
const AdminDashboardScreen = lazy(() => import('./screens/AdminDashboardScreen').then((m) => ({ default: m.AdminDashboardScreen })));
const AdminProformaQueueScreen = lazy(() => import('./screens/AdminProformaQueueScreen').then((m) => ({ default: m.AdminProformaQueueScreen })));
const AdminDisputeQueueScreen = lazy(() => import('./screens/AdminDisputeQueueScreen').then((m) => ({ default: m.AdminDisputeQueueScreen })));
const AdminAnalyticsScreen = lazy(() => import('./screens/AdminAnalyticsScreen').then((m) => ({ default: m.AdminAnalyticsScreen })));
const AdminOpsScreen = lazy(() => import('./screens/AdminOpsScreen').then((m) => ({ default: m.AdminOpsScreen })));
const DisputeScreen = lazy(() => import('./screens/DisputeScreen').then((m) => ({ default: m.DisputeScreen })));
const ClientArtisanProfileScreen = lazy(() => import('./screens/ClientArtisanProfileScreen').then((m) => ({ default: m.ClientArtisanProfileScreen })));
const ArtisanProformaScreen = lazy(() => import('./screens/ArtisanProformaScreen').then((m) => ({ default: m.ArtisanProformaScreen })));
const ArtisanEarningsScreen = lazy(() => import('./screens/ArtisanEarningsScreen').then((m) => ({ default: m.ArtisanEarningsScreen })));
const ClientPaymentsScreen = lazy(() => import('./screens/ClientPaymentsScreen').then((m) => ({ default: m.ClientPaymentsScreen })));
const FavoritesScreen = lazy(() => import('./screens/FavoritesScreen').then((m) => ({ default: m.FavoritesScreen })));
const RecurringPlansScreen = lazy(() => import('./screens/RecurringPlansScreen').then((m) => ({ default: m.RecurringPlansScreen })));
const ClientQuotesScreen = lazy(() => import('./screens/ClientQuotesScreen').then((m) => ({ default: m.ClientQuotesScreen })));
const ArtisanQuoteInboxScreen = lazy(() => import('./screens/ArtisanQuoteInboxScreen').then((m) => ({ default: m.ArtisanQuoteInboxScreen })));
const WalletScreen = lazy(() => import('./screens/WalletScreen').then((m) => ({ default: m.WalletScreen })));
const AdminPromosScreen = lazy(() => import('./screens/AdminPromosScreen').then((m) => ({ default: m.AdminPromosScreen })));
const ArtisanCatalogueScreen = lazy(() => import('./screens/ArtisanCatalogueScreen').then((m) => ({ default: m.ArtisanCatalogueScreen })));
const AdminCatalogueScreen = lazy(() => import('./screens/AdminCatalogueScreen').then((m) => ({ default: m.AdminCatalogueScreen })));
const AdminTrustScreen = lazy(() => import('./screens/AdminTrustScreen').then((m) => ({ default: m.AdminTrustScreen })));
const ArtisanPublicProfileScreen = lazy(() => import('./screens/ArtisanPublicProfileScreen').then((m) => ({ default: m.ArtisanPublicProfileScreen })));
const SafetyCentreScreen = lazy(() => import('./screens/SafetyCentreScreen').then((m) => ({ default: m.SafetyCentreScreen })));
const SharedJobStatusScreen = lazy(() => import('./screens/SharedJobStatusScreen').then((m) => ({ default: m.SharedJobStatusScreen })));
const AdminSafetyScreen = lazy(() => import('./screens/AdminSafetyScreen').then((m) => ({ default: m.AdminSafetyScreen })));
const AdminSupportScreen = lazy(() => import('./screens/AdminSupportScreen').then((m) => ({ default: m.AdminSupportScreen })));
const ArtisanProScreen = lazy(() => import('./screens/ArtisanProScreen').then((m) => ({ default: m.ArtisanProScreen })));
const AdminProScreen = lazy(() => import('./screens/AdminProScreen').then((m) => ({ default: m.AdminProScreen })));
const OrganizationScreen = lazy(() => import('./screens/OrganizationScreen').then((m) => ({ default: m.OrganizationScreen })));
const ArtisanMaterialsScreen = lazy(() => import('./screens/ArtisanMaterialsScreen').then((m) => ({ default: m.ArtisanMaterialsScreen })));
const ClientMaterialsScreen = lazy(() => import('./screens/ClientMaterialsScreen').then((m) => ({ default: m.ClientMaterialsScreen })));
const AdminMaterialsScreen = lazy(() => import('./screens/AdminMaterialsScreen').then((m) => ({ default: m.AdminMaterialsScreen })));
const GuaranteeClaimsScreen = lazy(() => import('./screens/GuaranteeClaimsScreen').then((m) => ({ default: m.GuaranteeClaimsScreen })));
const AdminGuaranteeScreen = lazy(() => import('./screens/AdminGuaranteeScreen').then((m) => ({ default: m.AdminGuaranteeScreen })));
const AcademyScreen = lazy(() => import('./screens/AcademyScreen').then((m) => ({ default: m.AcademyScreen })));
const AdminAcademyScreen = lazy(() => import('./screens/AdminAcademyScreen').then((m) => ({ default: m.AdminAcademyScreen })));
const AdminAdminsScreen = lazy(() => import('./screens/AdminAdminsScreen').then((m) => ({ default: m.AdminAdminsScreen })));
const AdminSecurityScreen = lazy(() => import('./screens/AdminSecurityScreen').then((m) => ({ default: m.AdminSecurityScreen })));
const AdminEmailCampaignsScreen = lazy(() => import('./screens/AdminEmailCampaignsScreen').then((m) => ({ default: m.AdminEmailCampaignsScreen })));
import { useApp } from './context/AppContext';
import { ApiService } from './services';
import { Toast } from './components/Toast';
import { PwaPrompts } from './components/PwaPrompts';
import { ConsentBanner } from './components/ConsentBanner';
import { canAccessAdminScreen, ADMIN_SCREEN_ROLES, ADMIN_ROLE_LABELS } from './utils/adminRoles';
import { currentAdminHostKind, canUseAdminHost, ADMIN_HOST_LABELS } from './utils/adminHost';
const AdminMfaGate = lazy(() => import('./components/AdminMfaGate').then((m) => ({ default: m.AdminMfaGate })));
const PENDING_PROFILE_HIRE_KEY = 'artiva_pending_profile_hire';

const PROTECTED_SCREENS = new Set([
  'client_dash',
  'artisan_dash',
  'post_job',
  'match_list',
  'checkout',
  'complete_rating',
  'artisan_pending',
  'artisan_proforma',
  'admin_queue',
  'admin_dash',
  'admin_proforma',
  'admin_disputes',
  'admin_analytics',
  'admin_ops',
  'admin_promos',
  'admin_catalogue',
  'admin_trust',
  'admin_safety',
  'admin_support',
  'admin_pro',
  'artisan_pro',
  'safety_centre',
  'artisan_catalogue',
  'artisan_public_profile',
  'wallet',
  'dispute_screen',
  'artisan_earnings',
  'client_payments',
  'client_favorites',
  'recurring_plans',
  'client_quotes',
  'artisan_quotes',
  'chat_screen',
  'live_tracking',
  'organizations',
  'artisan_materials',
  'client_materials',
  'admin_materials',
  'guarantee_claims',
  'admin_guarantee',
  'artisan_academy',
  'admin_academy',
  'admin_admins',
  'admin_security',
  'admin_email_campaigns',
]);

const PENDING_PAYMENT_REFERENCE_KEY = 'artiva_pending_payment_reference';
const PENDING_PRO_REFERENCE_KEY = 'artiva_pending_pro_reference';
const PENDING_MATERIALS_REFERENCE_KEY = 'artiva_pending_materials_reference';

// Read the payment status the server reports, wherever it nests it. The
// verify response's own `success` flag is not proof of payment, only an
// explicit paid/held status from the server counts as paid.
function paymentStatusFrom(data) {
  const candidates = [
    data?.escrow_status,
    data?.payment_status,
    data?.status,
    data?.state,
    data?.payment?.escrow_status,
    data?.payment?.status,
    data?.data?.escrow_status,
    data?.data?.payment_status,
    data?.data?.status,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim().toLowerCase();
    }
  }
  return null;
}

function paymentJobIdFrom(data) {
  return (
    data?.job_id ||
    data?.jobId ||
    data?.job?.job_id ||
    data?.job?.id ||
    data?.match?.job_id ||
    data?.data?.job_id ||
    data?.data?.jobId ||
    null
  );
}

export function AppContent() {
  const {
    currentScreen,
    userRole,
    currentUser,
    activeJob,
    activeArtisan,
    authReady,
    postJobInitialTrade,
    routeParams,
    navigateTo,
    showToast,
  } = useApp();
  const [paymentReturn, setPaymentReturn] = useState(null);
  const paymentCheckStarted = useRef(false);
  const proCheckStarted = useRef(false);
  const materialsCheckStarted = useRef(false);
  const signInPromptShown = useRef(false);

  // Paystack sends the payer back with ?reference= / ?trxref=. Capture the
  // reference, strip it from the URL, and verify it with the server before
  // claiming anything about the payment. If the session is not restored yet
  // (or the user is signed out), keep the reference and verify after sign-in.
  useEffect(() => {
    if (!authReady) return;

    const params = new URLSearchParams(window.location.search);
    const reference = params.get('wallet_deposit') || params.get('reference') || params.get('trxref');
    if (reference) {
      try {
        window.sessionStorage.setItem(PENDING_PAYMENT_REFERENCE_KEY, reference);
      } catch {
        // Storage may be unavailable; verification below still runs now.
      }
      params.delete('wallet_deposit');
      params.delete('reference');
      params.delete('trxref');
      const query = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      );
    }

    let pendingReference = reference;
    if (!pendingReference) {
      try {
        pendingReference = window.sessionStorage.getItem(PENDING_PAYMENT_REFERENCE_KEY);
      } catch {
        pendingReference = null;
      }
    }
    if (!pendingReference || paymentCheckStarted.current) return;

    if (!currentUser) {
      if (!signInPromptShown.current) {
        signInPromptShown.current = true;
        setPaymentReturn({
          tone: 'info',
          message: 'Sign in to confirm the status of your payment. It has not been verified yet.',
        });
        navigateTo('login');
      }
      return;
    }

    paymentCheckStarted.current = true;
    try {
      window.sessionStorage.removeItem(PENDING_PAYMENT_REFERENCE_KEY);
    } catch {
      // Nothing to clean up if storage is unavailable.
    }
    setPaymentReturn({ tone: 'info', message: 'Confirming your payment with the server…' });

    (async () => {
      const dashboard = currentUser.role === 'artisan'
        ? 'artisan_dash'
        : currentUser.role === 'admin'
          ? 'admin_dash'
          : 'client_dash';
      try {
        if (String(pendingReference).startsWith('wallet_deposit_')) {
          const dep = await ApiService.verifyWalletDeposit(pendingReference);
          if (dep?.status === 'success') {
            setPaymentReturn({ tone: 'success', message: 'Wallet funded. Your balance has been credited.' });
            showToast('Wallet funded.', 'success');
          } else {
            setPaymentReturn({ tone: 'info', message: `Wallet deposit status: ${dep?.status || 'pending'}.` });
          }
          navigateTo('wallet');
          return;
        }
        const result = await ApiService.verifyPayment(pendingReference);
        const data = result?.data || {};
        const status = paymentStatusFrom(data);
        const jobId = paymentJobIdFrom(data);

        if (status && ['paid', 'success', 'held'].includes(status)) {
          setPaymentReturn({
            tone: 'success',
            message: 'Payment confirmed by the server and held for this job until completion is confirmed.',
          });
          showToast('Payment confirmed.', 'success');
          if (jobId) {
            try {
              const job = await ApiService.getJobById(jobId);
              navigateTo('chat_screen', { job });
              return;
            } catch {
              // Fall through to the dashboard if the job cannot be loaded.
            }
          }
          navigateTo(dashboard);
        } else if (status && ['failed', 'abandoned', 'cancelled', 'canceled', 'reversed', 'declined'].includes(status)) {
          setPaymentReturn({
            tone: 'error',
            message: `The server reports this payment as ${status}. No funds were confirmed for the job, you can try paying again from your dashboard.`,
          });
          showToast('Payment was not completed.', 'error');
          navigateTo(dashboard);
        } else if (status && ['refunded', 'refund_initiated', 'refund_processing'].includes(status)) {
          setPaymentReturn({
            tone: 'info',
            message: `The server reports this payment as ${status.replaceAll('_', ' ')}.`,
          });
          navigateTo(dashboard);
        } else if (status && ['pending', 'processing', 'ongoing', 'queued', 'initialized'].includes(status)) {
          setPaymentReturn({
            tone: 'info',
            message: 'Your payment is still pending confirmation from the server. Check your dashboard shortly, do not pay again yet.',
          });
          showToast('Payment pending confirmation.', 'info');
          navigateTo(dashboard);
        } else {
          setPaymentReturn({
            tone: 'error',
            message: 'We could not confirm this payment from the server response. Do not pay again until you have checked your dashboard or contacted support.',
          });
          showToast('Payment status could not be confirmed.', 'error');
          navigateTo(dashboard);
        }
      } catch (error) {
        setPaymentReturn({
          tone: 'error',
          message: `Payment verification failed${error?.message ? `: ${error.message}` : ''}. The payment has not been confirmed, do not pay again until you have checked your dashboard or contacted support.`,
        });
        showToast('Payment verification failed.', 'error');
        // A wallet deposit return stays on the wallet, success or not.
        navigateTo(String(pendingReference).startsWith('wallet_deposit_') ? 'wallet' : dashboard);
      }
    })();
  }, [authReady, currentUser, navigateTo, showToast]);

  // Artiva Pro checkout returns with ?pro_reference= (distinct from the
  // escrow ?reference=). Verify it with the server, only an explicit
  // success from the server counts as subscribed, then land on the Pro
  // screen showing the resulting status/period end.
  useEffect(() => {
    if (!authReady) return;
    const params = new URLSearchParams(window.location.search);
    const proReference = params.get('pro_reference');
    if (proReference) {
      try {
        window.sessionStorage.setItem(PENDING_PRO_REFERENCE_KEY, proReference);
      } catch {
        // Storage may be unavailable; verification below still runs now.
      }
      params.delete('pro_reference');
      const query = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      );
    }
    let pending = proReference;
    if (!pending) {
      try {
        pending = window.sessionStorage.getItem(PENDING_PRO_REFERENCE_KEY);
      } catch {
        pending = null;
      }
    }
    if (!pending || proCheckStarted.current || !currentUser) return;
    proCheckStarted.current = true;
    try {
      window.sessionStorage.removeItem(PENDING_PRO_REFERENCE_KEY);
    } catch {
      // Nothing to clean up if storage is unavailable.
    }
    (async () => {
      try {
        const result = await ApiService.verifyProCheckout(pending);
        if (result?.status === 'success' && result?.subscription?.entitled) {
          showToast('Artiva Pro is active. Welcome to Pro!', 'success');
        } else {
          showToast(
            `Artiva Pro payment status: ${result?.status || 'unconfirmed'}. It has not been confirmed as active, check your Pro screen before paying again.`,
            'info'
          );
        }
      } catch (error) {
        showToast(
          `Artiva Pro verification failed${error?.message ? `: ${error.message}` : ''}. Do not pay again until you have checked your Pro screen.`,
          'error'
        );
      }
      navigateTo('artisan_pro');
    })();
  }, [authReady, currentUser, navigateTo, showToast]);

  // Materials checkout returns with ?materials_reference= (separate escrow).
  // Verify with the server before claiming payment, then land on the client
  // materials screen showing the resulting order status.
  useEffect(() => {
    if (!authReady) return;
    const params = new URLSearchParams(window.location.search);
    const materialsReference = params.get('materials_reference');
    if (materialsReference) {
      try {
        window.sessionStorage.setItem(PENDING_MATERIALS_REFERENCE_KEY, materialsReference);
      } catch {
        // Storage may be unavailable; verification below still runs now.
      }
      params.delete('materials_reference');
      const query = params.toString();
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`
      );
    }
    let pending = materialsReference;
    if (!pending) {
      try {
        pending = window.sessionStorage.getItem(PENDING_MATERIALS_REFERENCE_KEY);
      } catch {
        pending = null;
      }
    }
    if (!pending || materialsCheckStarted.current || !currentUser) return;
    materialsCheckStarted.current = true;
    try {
      window.sessionStorage.removeItem(PENDING_MATERIALS_REFERENCE_KEY);
    } catch {
      // Nothing to clean up if storage is unavailable.
    }
    (async () => {
      try {
        const result = await ApiService.verifyMaterialsPayment(pending);
        if (result?.status === 'success' && result?.order?.status === 'paid') {
          showToast('Materials payment confirmed and held in the separate materials escrow.', 'success');
        } else {
          showToast(
            `Materials payment status: ${result?.status || 'unconfirmed'}. Check your materials orders before paying again.`,
            'info'
          );
        }
      } catch (error) {
        showToast(
          `Materials payment verification failed${error?.message ? `: ${error.message}` : ''}. Do not pay again until you have checked your materials orders.`,
          'error'
        );
      }
      navigateTo('client_materials');
    })();
  }, [authReady, currentUser, navigateTo, showToast]);

  // A signed-out visitor who tapped Hire on a public profile returns to
  // that profile after signing in.
  useEffect(() => {
    if (!authReady || !currentUser || currentUser.role === 'artisan') return;
    let slug = null;
    try { slug = window.sessionStorage.getItem(PENDING_PROFILE_HIRE_KEY); } catch { /* ignore */ }
    if (!slug) return;
    try { window.sessionStorage.removeItem(PENDING_PROFILE_HIRE_KEY); } catch { /* ignore */ }
    navigateTo('public_artisan_profile', {
      path: `/artisan/${slug}`,
      routeParams: { slug },
    });
  }, [authReady, currentUser, navigateTo]);

  const renderScreen = () => {
    if (!authReady) {
      return (<div className="min-h-screen bg-[#F4F8F8] flex flex-col items-center justify-center gap-4" role="status" aria-label="Loading Artiva"><div className="w-10 h-10 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" aria-hidden="true" /><p className="text-sm font-medium text-[#0E3B40]">Loading Artiva…</p></div>);
    }
    const adminKind = currentAdminHostKind();
    if (adminKind) {
      if (!currentUser) return <LoginPage />;
      if (!canUseAdminHost(currentUser, adminKind)) {
        return (
          <div className="min-h-screen bg-[#F4F8F8] flex items-center justify-center px-4">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 max-w-sm text-center space-y-3">
              <h1 className="font-extrabold text-[#0E3B40]">403, {ADMIN_HOST_LABELS[adminKind]} only</h1>
              <p className="text-sm text-slate-600">{adminKind === 'superadmin'
                ? 'This site is for the Artiva super admin only. Your account does not have the super admin role.'
                : 'This site is for Artiva admins with an allocated role. Your account does not have one.'}</p>
              <a href={adminKind === 'admin' ? 'https://superadmin.myartiva.app' : 'https://admin.myartiva.app'} className="inline-flex min-h-[44px] items-center bg-[#147A84] text-white font-bold px-4 py-2 rounded-xl">{adminKind === 'admin' ? 'Go to Super Admin' : 'Go to Admin'}</a>
            </div>
          </div>
        );
      }
      if (!currentScreen.startsWith('admin_')) return <AdminDashboardScreen />;
    }
    if (PROTECTED_SCREENS.has(currentScreen) && !currentUser) {
      return <LoginPage />;
    }
    if (currentScreen.startsWith('admin_') && currentUser?.role !== 'admin') {
      return currentUser?.role === 'artisan' ? <ArtisanDashboardScreen /> : <LoginPage />;
    }
    if (currentScreen.startsWith('admin_') && !canAccessAdminScreen(currentUser, currentScreen, adminKind)) {
      const needed = (ADMIN_SCREEN_ROLES[currentScreen] || []).map((r) => ADMIN_ROLE_LABELS[r]).join(' or ');
      return (
        <div className="min-h-screen bg-[#F4F8F8] flex items-center justify-center px-4">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 max-w-sm text-center space-y-3">
            <h1 className="font-extrabold text-[#0E3B40]">403, section not allocated to you</h1>
            <p className="text-sm text-slate-600">This admin section requires the {needed || 'super admin'} role. Ask a super admin to allocate it to your account.</p>
            <button type="button" onClick={() => navigateTo('admin_dash')} className="min-h-[44px] bg-[#147A84] text-white font-bold px-4 py-2 rounded-xl">Back to my admin sections</button>
          </div>
        </div>
      );
    }
    // artisan_signup is the application form for people who are not artisans
    // yet, so it stays reachable signed-out and for clients. Every other
    // artisan_* screen still requires an artisan/admin account.
    if (
      currentScreen !== 'artisan_signup'
      && currentScreen.startsWith('artisan_')
      && !['artisan', 'admin'].includes(currentUser?.role)
    ) {
      return currentUser ? <ClientDashboardScreen /> : <LoginPage />;
    }
    if (['client_dash', 'post_job', 'match_list', 'checkout', 'complete_rating', 'client_payments', 'client_favorites', 'client_quotes', 'client_materials'].includes(currentScreen)
      && !['client', 'admin'].includes(currentUser?.role)) {
      return currentUser ? <ArtisanDashboardScreen /> : <LoginPage />;
    }

    switch (currentScreen) {
      case 'home':
        // Website opens directly on the homepage: no splash, no
        // onboarding gate (owner direction 2026-12-28). Splash and
        // onboarding live in the mobile app only.
        return <HomeScreen />;
      case 'find_artisans':
        return <FindArtisansPage />;
      case 'how_it_works':
        return <HowItWorksPage />;
      case 'become_artisan':
        return <BecomeArtisanPage />;
      case 'about_us':
        return <AboutUsPage />;
      case 'help_center':
        return <HelpCenterPage initialSlug={routeParams.slug || null} />;
      case 'support':
        return <SupportScreen />;
      case 'support_ticket':
        return <SupportScreen token={routeParams.token} />;
      case 'organizations':
        return <OrganizationScreen />;
      case 'org_invite':
        return <OrganizationScreen inviteToken={routeParams.token} />;
      case 'safety':
        return <SafetyPage />;
      case 'guarantee':
        return <GuaranteePage />;
      case 'guarantee_claims':
        return <GuaranteeClaimsScreen initialJobId={routeParams.jobId || null} />;
      case 'admin_guarantee':
        return <AdminGuaranteeScreen />;
      case 'artisan_academy':
        return <AcademyScreen />;
      case 'admin_academy':
        return <AdminAcademyScreen />;
      case 'terms':
        return <LegalPage type="terms" />;
      case 'privacy':
        return <LegalPage type="privacy" />;
      case 'jobs_board':
        return currentUser ? (userRole === 'artisan' ? <ArtisanDashboardScreen /> : <ClientDashboardScreen />) : <FindArtisansPage />;

      case 'onboarding':
        // Legacy screen name: website has no onboarding/splash.
        return <HomeScreen />;
      case 'auth':
        return <AuthScreen role={userRole} />;
      case 'login':
        return <LoginPage />;
      case 'signup':
        return <SignUpPage />;

      case 'client_dash':
        return <ClientDashboardScreen />;
      case 'post_job':
        return <PostJobScreen initialTrade={postJobInitialTrade} />;
      case 'match_list':
        return <MatchListScreen />;
      case 'checkout':
        return <PaystackCheckoutModal />;
      case 'complete_rating':
        return <JobCompletionRatingModal />;
      case 'live_tracking':
        return <LiveTrackingScreen />;
      case 'chat_screen':
        return <ChatScreen job={activeJob} artisan={activeArtisan} />;
      case 'client_artisan_profile':
        return <ClientArtisanProfileScreen artisan={activeArtisan} job={activeJob} />;

      case 'artisan_signup':
        return <ArtisanSignupScreen />;
      case 'artisan_pending':
        return <VerificationPendingScreen />;
      case 'artisan_dash':
        return <ArtisanDashboardScreen />;
      case 'artisan_proforma':
        return <ArtisanProformaScreen job={activeJob} />;
      case 'artisan_materials':
        return <ArtisanMaterialsScreen job={activeJob} />;
      case 'client_materials':
        return <ClientMaterialsScreen />;
      case 'admin_materials':
        return <AdminMaterialsScreen />;

      case 'admin_queue':
        return <AdminQueueScreen />;
      case 'admin_dash':
        return <AdminDashboardScreen />;
      case 'admin_proforma':
        return <AdminProformaQueueScreen />;
      case 'admin_disputes':
        return <AdminDisputeQueueScreen />;
      case 'admin_analytics':
        return <AdminAnalyticsScreen />;
      case 'admin_ops':
        return <AdminOpsScreen />;
      case 'admin_promos':
        return <AdminPromosScreen />;
      case 'admin_catalogue':
        return <AdminCatalogueScreen />;
      case 'admin_trust':
        return <AdminTrustScreen />;
      case 'admin_safety':
        return <AdminSafetyScreen />;
      case 'admin_support':
        return <AdminSupportScreen />;
      case 'admin_pro':
        return <AdminProScreen />;
      case 'admin_admins':
        return <AdminAdminsScreen />;
      case 'admin_security':
        return <AdminSecurityScreen />;
      case 'admin_email_campaigns':
        return <AdminEmailCampaignsScreen />;
      case 'unsubscribe':
        return <UnsubscribePage />;
      case 'artisan_pro':
        return <ArtisanProScreen />;
      case 'safety_centre':
        return <SafetyCentreScreen />;
      case 'shared_job_status':
        return <SharedJobStatusScreen token={routeParams.token} />;
      case 'catalogue':
        return <CatalogueScreen initialSlug={routeParams.slug} />;
      case 'public_directory':
        return <ArtisanDirectoryScreen />;
      case 'public_artisan_profile':
        return <PublicArtisanProfileScreen slug={routeParams.slug} />;
      case 'service_landing':
        return <ServiceLandingScreen trade={routeParams.trade} city={routeParams.city} />;
      case 'artisan_public_profile':
        return <ArtisanPublicProfileScreen />;
      case 'artisan_catalogue':
        return <ArtisanCatalogueScreen />;
      case 'wallet':
        return <WalletScreen />;
      case 'dispute_screen':
        return <DisputeScreen job={activeJob} />;
      case 'artisan_earnings':
        return <ArtisanEarningsScreen />;
      case 'client_payments':
        return <ClientPaymentsScreen />;
      case 'client_favorites':
        return <FavoritesScreen />;
      case 'recurring_plans':
        return <RecurringPlansScreen />;
      case 'client_quotes':
        return <ClientQuotesScreen />;
      case 'artisan_quotes':
        return <ArtisanQuoteInboxScreen />;

      case 'not_found':
      default:
        return <NotFoundPage />;
    }
  };

  const paymentReturnStyles = {
    success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    error: 'bg-red-50 border-red-200 text-red-900',
    info: 'bg-[#E8F5F6] border-[#147A84]/30 text-[#0E3B40]',
  };

  return (
    <div className="min-h-screen font-sans antialiased">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[80] focus:bg-white focus:text-[#0E3B40] focus:px-4 focus:py-2 focus:rounded-xl focus:font-bold"
      >
        Skip to main content
      </a>
      {paymentReturn && (
        <div
          role="status"
          className={`fixed top-3 left-4 right-4 z-[60] max-w-md mx-auto p-3.5 rounded-xl border shadow-lg flex items-start justify-between gap-3 ${paymentReturnStyles[paymentReturn.tone] || paymentReturnStyles.info}`}
        >
          <p className="text-sm font-medium leading-snug">{paymentReturn.message}</p>
          <button
            type="button"
            onClick={() => setPaymentReturn(null)}
            className="text-xs font-bold shrink-0 underline"
          >
            Dismiss
          </button>
        </div>
      )}
      <div id="main-content" tabIndex={-1}>
        <Suspense fallback={(
          <div className="min-h-screen bg-[#F4F8F8] flex flex-col items-center justify-center gap-4" role="status" aria-label="Loading">
            <div className="w-10 h-10 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" aria-hidden="true" />
            <p className="text-sm font-medium text-[#0E3B40]">Loading…</p>
          </div>
        )}>
          {/* Gate stays mounted across navigation: keying it by screen
              remounted it on every click and re-demanded a code. Only
              the page content below is keyed for the enter animation. */}
          <AdminMfaGate key={currentUser?.uid || 'anonymous'} active={currentUser?.role === 'admin'
            && Boolean(currentAdminHostKind() || currentScreen.startsWith('admin_'))}>
            <div key={currentScreen} className="page-enter">
              {renderScreen()}
            </div>
          </AdminMfaGate>
        </Suspense>
      </div>
      {!currentAdminHostKind() && <PwaPrompts />}
      <ConsentBanner suppressed={Boolean(currentAdminHostKind())} />
      <Toast />
    </div>
  );
}
