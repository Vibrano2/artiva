import React, { useEffect, useRef, useState } from 'react';
import { useApp } from './context/AppContext';
import { PwaPrompts, Toast } from './components';
import { ApiService } from './services';
import {
  HomeScreen,
  FindArtisansPage,
  HowItWorksPage,
  BecomeArtisanPage,
  AboutUsPage,
  HelpCenterPage,
  SafetyPage,
  LegalPage,
  NotFoundPage,
  OnboardingScreen,
  AuthScreen,
  LoginPage,
  SignUpPage,
  ClientDashboardScreen,
  PostJobScreen,
  MatchListScreen,
  PaystackCheckoutModal,
  JobCompletionRatingModal,
  LiveTrackingScreen,
  ChatScreen,
  ArtisanSignupScreen,
  VerificationPendingScreen,
  ArtisanDashboardScreen,
  AdminQueueScreen,
  AdminDashboardScreen,
  AdminProformaQueueScreen,
  AdminDisputeQueueScreen,
  AdminAnalyticsScreen,
  AdminOpsScreen,
  DisputeScreen,
  ClientArtisanProfileScreen,
  ArtisanProformaScreen,
  ArtisanEarningsScreen,
  ClientPaymentsScreen,
  FavoritesScreen,
  RecurringPlansScreen,
  ClientQuotesScreen,
  ArtisanQuoteInboxScreen,
  WalletScreen,
  AdminPromosScreen,
  CatalogueScreen,
  ArtisanCatalogueScreen,
  AdminCatalogueScreen,
  AdminTrustScreen,
  PublicArtisanProfileScreen,
  ArtisanDirectoryScreen,
  ServiceLandingScreen,
  ArtisanPublicProfileScreen,
  SafetyCentreScreen,
  SharedJobStatusScreen,
  AdminSafetyScreen,
  SupportScreen,
  AdminSupportScreen,
  ArtisanProScreen,
  AdminProScreen,
  OrganizationScreen,
  ArtisanMaterialsScreen,
  ClientMaterialsScreen,
  AdminMaterialsScreen,
  GuaranteePage,
  GuaranteeClaimsScreen,
  AdminGuaranteeScreen,
  AcademyScreen,
  AdminAcademyScreen,
  AdminAdminsScreen,
} from './screens';
import { canAccessAdminScreen, ADMIN_SCREEN_ROLES, ADMIN_ROLE_LABELS } from './utils/adminRoles';
import { PENDING_PROFILE_HIRE_KEY } from './screens/PublicArtisanProfileScreen';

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
]);

const PENDING_PAYMENT_REFERENCE_KEY = 'artiva_pending_payment_reference';
const PENDING_PRO_REFERENCE_KEY = 'artiva_pending_pro_reference';
const PENDING_MATERIALS_REFERENCE_KEY = 'artiva_pending_materials_reference';

// Read the payment status the server reports, wherever it nests it. The
// verify response's own `success` flag is not proof of payment — only an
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
    const reference = params.get('reference') || params.get('trxref');
    if (reference) {
      try {
        window.sessionStorage.setItem(PENDING_PAYMENT_REFERENCE_KEY, reference);
      } catch {
        // Storage may be unavailable; verification below still runs now.
      }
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
            message: `The server reports this payment as ${status}. No funds were confirmed for the job — you can try paying again from your dashboard.`,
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
            message: 'Your payment is still pending confirmation from the server. Check your dashboard shortly — do not pay again yet.',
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
          message: `Payment verification failed${error?.message ? `: ${error.message}` : ''}. The payment has not been confirmed — do not pay again until you have checked your dashboard or contacted support.`,
        });
        showToast('Payment verification failed.', 'error');
        navigateTo(dashboard);
      }
    })();
  }, [authReady, currentUser, navigateTo, showToast]);

  // Artiva Pro checkout returns with ?pro_reference= (distinct from the
  // escrow ?reference=). Verify it with the server — only an explicit
  // success from the server counts as subscribed — then land on the Pro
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
            `Artiva Pro payment status: ${result?.status || 'unconfirmed'}. It has not been confirmed as active — check your Pro screen before paying again.`,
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
      return <div className="min-h-screen bg-[#F4F8F8] flex items-center justify-center"><div className="w-10 h-10 border-4 border-[#16858F] border-t-transparent rounded-full animate-spin" /></div>;
    }
    if (PROTECTED_SCREENS.has(currentScreen) && !currentUser) {
      return <LoginPage />;
    }
    if (currentScreen.startsWith('admin_') && currentUser?.role !== 'admin') {
      return currentUser?.role === 'artisan' ? <ArtisanDashboardScreen /> : <LoginPage />;
    }
    if (currentScreen.startsWith('admin_') && !canAccessAdminScreen(currentUser, currentScreen)) {
      const needed = (ADMIN_SCREEN_ROLES[currentScreen] || []).map((r) => ADMIN_ROLE_LABELS[r]).join(' or ');
      return (
        <div className="min-h-screen bg-[#F4F8F8] flex items-center justify-center px-4">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 max-w-sm text-center space-y-3">
            <h1 className="font-extrabold text-[#0E3B40]">403 — section not allocated to you</h1>
            <p className="text-sm text-slate-500">This admin section requires the {needed || 'super admin'} role. Ask a super admin to allocate it to your account.</p>
            <button type="button" onClick={() => navigateTo('admin_dash')} className="bg-[#16858F] text-white font-bold px-4 py-2 rounded-xl">Back to my admin sections</button>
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
        return <OnboardingScreen />;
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
    info: 'bg-[#E8F5F6] border-[#16858F]/30 text-[#0E3B40]',
  };

  return (
    <div className="min-h-screen font-sans antialiased">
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
      {renderScreen()}
      <PwaPrompts />
      <Toast />
    </div>
  );
}
