import React, { useEffect, useRef, useState } from 'react';
import { Header } from '../components/Header';
import { ArtivaLogo } from '../components/ArtivaLogo';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { OfflineBanner } from '../components/OfflineBanner';
import { Turnstile } from '../components/Turnstile';
import { ShieldCheck, ArrowRight, RefreshCw, Eye, EyeOff, MailCheck } from 'lucide-react';
import {
  signInWithCustomToken,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  updateProfile
} from 'firebase/auth';
import { auth } from '../config/firebase';
import { usePhoneAuthStatus } from '../hooks/usePhoneAuthStatus';
import {
  formatNigerianPhoneNumber,
  formatAuthError,
  phoneOtpErrorMessage
} from '../utils/authUtils';

export function AuthScreen({ role = 'client', initialMode = 'signup', initialMethod = 'email' }) {
  const { navigateTo, setCurrentUser, setUserRole, showToast, t } = useApp();

  const [authMode, setAuthMode] = useState(initialMode);
  const [step, setStep] = useState(1);
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [otp, setOtp] = useState('');
  const [ndprConsent, setNdprConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [timer, setTimer] = useState(0);
  // E.164 number the current code was sent to (verify/resend target,
  // independent of later edits to the phone input).
  const [sentPhone, setSentPhone] = useState('');
  // Email stays the default method; the phone tab only enables once the
  // backend status check confirms SMS is configured (fail closed).
  const [phoneAuthEnabled, setPhoneAuthEnabled] = usePhoneAuthStatus();
  const [method, setMethod] = useState(initialMethod === 'phone' ? 'phone' : 'email');
  const timerRef = useRef(null);
  // Turnstile tokens are single-use and consumed by each send/verify
  // POST; bumping this remounts the widget for a fresh token (resend).
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState(null);
  // Set after email sign-up / unverified email sign-in: the account is
  // already synced and usable; this only offers resend + continue.
  const [verifyNotice, setVerifyNotice] = useState(null);

  const completeSignIn = (user) => {
    const effectiveRole = user?.role;
    if (!user?.uid || !['client', 'artisan', 'admin'].includes(effectiveRole)) {
      throw new Error('Your account could not be verified.');
    }
    setCurrentUser(user);
    setUserRole(effectiveRole);
    navigateTo(effectiveRole === 'admin' ? 'admin_dash' : `${effectiveRole}_dash`);
  };

  const syncFirebaseUser = async (firebaseUser) => {
    const token = await firebaseUser.getIdToken();
    if (authMode !== 'signup') return ApiService.verifyFirebaseToken(token, role);
    if (role !== 'client') {
      throw new Error('Artisan accounts must be created through the artisan application.');
    }
    if (!firstName.trim() || !lastName.trim()) {
      throw new Error(t('auth.nameRequired'));
    }
    return ApiService.registerClient({
      idToken: token,
      first_name: firstName.trim(),
      last_name: lastName.trim(),
    });
  };

  useEffect(() => () => window.clearInterval(timerRef.current), []);

  const startTimer = () => {
    window.clearInterval(timerRef.current);
    setTimer(60);
    timerRef.current = window.setInterval(() => {
      setTimer((prev) => {
        if (prev <= 1) {
          window.clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  // Social sign-in requires the same NDPR consent as the OTP path.
  const requireNdprConsent = () => {
    if (ndprConsent) return true;
    setError(t('auth.consentRequired'));
    return false;
  };

  /**
   * Handle Google Sign-In
   */
  const handleGoogleSignIn = async () => {
    setError(null);
    if (!requireNdprConsent()) return;
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const syncRes = await syncFirebaseUser(result.user);
      const user = syncRes.user;

      completeSignIn(user);
      setLoading(false);
      showToast('Signed in with Google successfully!', 'success');
    } catch (err) {
      setLoading(false);
      const friendlyMsg = formatAuthError(err);
      setError(friendlyMsg);
    }
  };

  /**
   * Handle Apple Sign-In
   */
  const handleAppleSignIn = async () => {
    setError(null);
    if (!requireNdprConsent()) return;
    setLoading(true);
    try {
      const provider = new OAuthProvider('apple.com');
      const result = await signInWithPopup(auth, provider);
      const syncRes = await syncFirebaseUser(result.user);
      const user = syncRes.user;

      completeSignIn(user);
      setLoading(false);
      showToast('Signed in with Apple successfully!', 'success');
    } catch (err) {
      setLoading(false);
      const friendlyMsg = formatAuthError(err);
      setError(friendlyMsg);
    }
  };

  /**
   * Send an SMS code through the custom OTP backend
   * (POST /api/auth/phone/send-otp; apiConfig attaches the Turnstile
   * token). Also used for resend from the code-entry step, where
   * sentPhone is the target.
   */
  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    if (!phoneAuthEnabled) return;
    setError(null);
    setNotice(null);

    const { formatted, isValid } = formatNigerianPhoneNumber(step === 2 && sentPhone ? sentPhone : phone);
    if (!isValid) {
      setError(t('auth.invalidPhone'));
      return;
    }
    if (authMode === 'signup' && (!firstName.trim() || !lastName.trim())) {
      setError(t('auth.nameRequired'));
      return;
    }
    if (!ndprConsent) {
      setError(t('auth.consentRequired'));
      return;
    }

    setLoading(true);
    try {
      await ApiService.sendPhoneOtp(formatted);
      setSentPhone(formatted);
      setOtp('');
      setLoading(false);
      setStep(2);
      showToast(t('auth.codeSentTo', { phone: formatted }), 'success');
      startTimer();
    } catch (err) {
      setLoading(false);
      if (err?.code === 'SMS_NOT_CONFIGURED' || err?.status === 503) {
        // Backend says SMS is off after all: fail closed to the
        // "Coming soon" state instead of offering a broken form.
        setPhoneAuthEnabled(false);
        setMethod('email');
        setStep(1);
      } else if (err?.code === 'OTP_COOLDOWN') {
        // A code was sent recently and may still be usable: go to code
        // entry and hold resend for the cooldown window.
        setSentPhone(formatted);
        setStep(2);
        startTimer();
      }
      setError(phoneOtpErrorMessage(err, t) || formatAuthError(err));
    } finally {
      setTurnstileKey((key) => key + 1);
    }
  };

  /**
   * Verify the SMS code (POST /api/auth/phone/verify-otp), sign in with
   * the returned Firebase custom token, then land in the exact same
   * syncFirebaseUser profile/role path as Google/email.
   */
  const handleVerifyOtp = async (e) => {
    if (e) e.preventDefault();
    if (!otp || otp.length < 6) {
      setError(t('auth.enterSixDigitCode'));
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const { formatted, isValid } = formatNigerianPhoneNumber(sentPhone || phone);
      if (!isValid) throw new Error(t('auth.invalidPhone'));
      const data = await ApiService.verifyPhoneOtp(formatted, otp);
      let firebaseUser;
      if (data?.customToken) {
        const result = await signInWithCustomToken(auth, data.customToken);
        firebaseUser = result.user;
      } else if (data?.linked && auth.currentUser) {
        // Already signed in: the backend linked the number to that
        // account instead of minting a token; sync the same user.
        firebaseUser = auth.currentUser;
      } else {
        throw new Error(t('auth.smsNotConfigured'));
      }
      const syncRes = await syncFirebaseUser(firebaseUser);

      completeSignIn(syncRes.user);
      setLoading(false);
      showToast('Authentication successful!', 'success');
    } catch (err) {
      setLoading(false);
      setError(phoneOtpErrorMessage(err, t) || formatAuthError(err));
    } finally {
      setTurnstileKey((key) => key + 1);
    }
  };

  /**
   * Handle email + password sign-up / sign-in. Lands in the exact same
   * syncFirebaseUser profile/role path as phone and Google. Email
   * verification is sent but never blocks access (nothing in the app or
   * backend gates on email_verified); unverified users get a notice with
   * resend + continue instead.
   */
  const handleEmailAuth = async (e) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError(t('auth.invalidEmail') || 'Please enter a valid email address.');
      return;
    }
    if (authMode === 'signup' && (!firstName.trim() || !lastName.trim())) {
      setError(t('auth.nameRequired'));
      return;
    }
    if (authMode === 'signup' && password.length < 6) {
      setError('That password is too weak. Use at least 6 characters.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    if (!requireNdprConsent()) return;

    setLoading(true);
    try {
      let firebaseUser;
      if (authMode === 'signup') {
        const result = await createUserWithEmailAndPassword(auth, address, password);
        firebaseUser = result.user;
        try {
          await updateProfile(firebaseUser, {
            displayName: `${firstName.trim()} ${lastName.trim()}`,
          });
        } catch { /* display name is cosmetic; profile doc carries the name */ }
        try {
          await sendEmailVerification(firebaseUser);
        } catch { /* resend is offered on the notice screen */ }
      } else {
        const result = await signInWithEmailAndPassword(auth, address, password);
        firebaseUser = result.user;
      }
      const syncRes = await syncFirebaseUser(firebaseUser);
      setLoading(false);
      if (!firebaseUser.emailVerified) {
        setVerifyNotice({ user: syncRes.user, email: address });
      } else {
        completeSignIn(syncRes.user);
        showToast('Authentication successful!', 'success');
      }
    } catch (err) {
      setLoading(false);
      setError(formatAuthError(err));
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setLoading(true);
    try {
      if (auth.currentUser) await sendEmailVerification(auth.currentUser);
      setNotice(t('auth.verificationResent'));
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setError(null);
    setNotice(null);
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError('Enter your email address first, then tap Forgot password.');
      return;
    }
    setLoading(true);
    try {
      await ApiService.resetPassword(address);
    } catch (err) {
      // Same message either way: never reveal whether the email exists.
      if (err?.code && err.code !== 'auth/user-not-found') {
        setLoading(false);
        setError(formatAuthError(err));
        return;
      }
    }
    setLoading(false);
    setNotice(t('auth.resetSent'));
  };

  const consentBlock = (
    <>
      <div className="flex items-start gap-3 select-none p-2 min-h-[44px] rounded-xl hover:bg-white/30 transition-colors text-left">
        <input
          id="auth-ndpr-consent"
          type="checkbox"
          checked={ndprConsent}
          onChange={(e) => setNdprConsent(e.target.checked)}
          className="w-5 h-5 mt-0.5 accent-[#147A84] flex-shrink-0"
        />
        <span className="text-sm text-[#444] leading-6">
          <label htmlFor="auth-ndpr-consent" className="cursor-pointer">I agree to</label>{' '}
          <a href="/terms" onClick={(e) => { e.preventDefault(); navigateTo('terms'); }} className="font-bold underline text-[#0E5C63] inline-block py-2 -my-2">Artiva's Terms</a>
          {' '}and{' '}
          <a href="/privacy" onClick={(e) => { e.preventDefault(); navigateTo('privacy'); }} className="font-bold underline text-[#0E5C63] inline-block py-2 -my-2">Privacy Policy</a>.
        </span>
      </div>
      <Turnstile key={turnstileKey} action="auth" />
    </>
  );

  const nameFields = authMode === 'signup' && (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-left">
      <label className="text-[13px] font-semibold text-[#444]">
        {t('auth.firstName')}
        <input
          type="text"
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          autoComplete="given-name"
          maxLength={80}
          className="mt-1.5 w-full p-[13px_14px] text-[15px] text-[#222] border-[1.5px] border-[#e0e0e0] rounded-[10px] outline-hidden bg-[#fafafa] focus:border-[#147A84] focus:bg-white focus:ring-4 focus:ring-[#147A84]/25"
          required
        />
      </label>
      <label className="text-[13px] font-semibold text-[#444]">
        {t('auth.lastName')}
        <input
          type="text"
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          autoComplete="family-name"
          maxLength={80}
          className="mt-1.5 w-full p-[13px_14px] text-[15px] text-[#222] border-[1.5px] border-[#e0e0e0] rounded-[10px] outline-hidden bg-[#fafafa] focus:border-[#147A84] focus:bg-white focus:ring-4 focus:ring-[#147A84]/25"
          required
        />
      </label>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#06151F] flex flex-col justify-between relative overflow-hidden">

      <div className="relative z-30">
        <Header backTo="onboarding" />
      </div>

      <div className="relative z-30">
        <OfflineBanner onRetry={step === 2 ? handleVerifyOtp : method === 'phone' ? handleSendOtp : handleEmailAuth} />
      </div>

      <main className="max-w-md mx-auto w-full px-4 py-8 flex-1 flex flex-col justify-center relative z-20">
        <div 
          className="bg-white p-6 sm:p-11 pb-7 sm:pb-9 shadow-2xl rounded-[18px] text-center transition-all duration-800 ease-in-out"
          style={{
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.18)',
            opacity: 1,
            pointerEvents: 'auto',
            transform: 'translateY(0)'
          }}
        >
          <div className="mb-6 flex flex-col items-center">
            <div className="mb-4">
              <ArtivaLogo size="md" showWordmark={false} />
            </div>
            <h1 className="text-[26px] text-[#1f1f1f] mb-1.5 tracking-[0.5px] font-semibold">
              {step === 1
                ? (authMode === 'signup' ? t('auth.signupTitle') : t('auth.loginTitle'))
                : t('auth.enterCode')}
            </h1>
            <p className="text-[14px] text-[#595959] mb-[30px]">
              {step === 1
                ? (authMode === 'signup' ? t('auth.already') : t('auth.needAccount'))
                : (sentPhone ? t('auth.codeSentTo', { phone: sentPhone }) : t('auth.otpSent'))}
            </p>
          </div>

          {step === 1 && (
            <div className="relative flex bg-slate-100 p-1 rounded-xl mb-6 shadow-xs border border-slate-200">
              <span aria-hidden="true" className="tab-slide absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg bg-[#147A84] shadow-xs" style={{ transform: authMode === 'login' ? 'translateX(100%)' : 'translateX(0)' }} />
              <button
                onClick={() => setAuthMode('signup')}
                className={`relative z-10 flex-1 min-h-[44px] py-2.5 text-sm font-bold rounded-lg transition-colors btn-press ${
                  authMode === 'signup' ? 'text-white' : 'text-[#6b6b6b] hover:text-[#1f1f1f]'
                }`}
                type="button"
              >
                {t('common.signup')}
              </button>
              <button
                onClick={() => setAuthMode('login')}
                className={`relative z-10 flex-1 min-h-[44px] py-2.5 text-sm font-bold rounded-lg transition-colors btn-press ${
                  authMode === 'login' ? 'text-white' : 'text-[#6b6b6b] hover:text-[#1f1f1f]'
                }`}
                type="button"
              >
                {t('common.login')}
              </button>
            </div>
          )}

          {step === 1 && (
            <div className="flex gap-3 mb-6">
              <button 
                type="button"
                onClick={handleAppleSignIn}
                disabled={loading}
                className="flex-1 flex items-center justify-center gap-2 min-h-[44px] py-2.5 bg-[#1f1f1f] hover:bg-black text-white text-[13px] font-bold rounded-xl transition-all shadow-xs disabled:opacity-50"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M16.636 12.008c0-3.033 2.47-4.49 2.584-4.568-1.423-2.083-3.626-2.368-4.407-2.4-1.879-.191-3.676 1.106-4.636 1.106-.962 0-2.441-1.077-3.987-1.047-2.016.03-3.882 1.171-4.918 2.975-2.093 3.625-.536 8.988 1.503 11.936 1.004 1.442 2.183 3.06 3.743 3.003 1.498-.059 2.062-.969 3.864-.969 1.796 0 2.308.97 3.867.94 1.603-.027 2.61-1.465 3.593-2.923 1.144-1.677 1.614-3.3 1.637-3.385-.035-.015-3.178-1.218-3.178-4.664M11.979 4.398c.816-1.004 1.365-2.404 1.215-3.805-1.205.048-2.673.811-3.518 1.815-.758.88-1.421 2.3-1.245 3.68 1.346.104 2.73-.708 3.548-1.69" /></svg>
                Apple
              </button>
              <button 
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="flex-1 flex items-center justify-center gap-2 min-h-[44px] py-2.5 bg-white hover:bg-gray-50 text-[#1f1f1f] text-[13px] font-bold rounded-xl transition-all shadow-xs border border-[#e0e0e0] disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
                Google
              </button>
            </div>
          )}

          {error && (
            <div key={error} role="alert" className="shake mb-4 p-3.5 bg-red-50/90 border border-red-200 text-red-800 text-xs font-semibold rounded-xl text-left shadow-xs">
              <p>{error}</p>
            </div>
          )}

          {notice && (
            <div role="status" className="mb-4 p-3.5 bg-emerald-50/90 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-xl text-left shadow-xs">
              <p>{notice}</p>
            </div>
          )}

          {verifyNotice ? (
            <div className="space-y-[18px]">
              <div className="flex flex-col items-center gap-2 text-center">
                <MailCheck className="w-10 h-10 text-[#147A84]" />
                <h2 className="text-[18px] font-semibold text-[#1f1f1f]">{t('auth.verifyEmailTitle')}</h2>
                <p className="text-[14px] text-[#595959]">
                  {t('auth.verifyEmailBody', { email: verifyNotice.email })}
                </p>
              </div>
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={loading}
                className="min-h-[44px] w-full p-[14px] text-[15px] font-bold text-[#147A84] bg-white border-[1.5px] border-[#147A84] rounded-[10px] cursor-pointer transition-all hover:bg-[#147A84]/5 disabled:opacity-50 flex justify-center items-center gap-2"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-[#147A84] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <span>{t('auth.resendVerification')}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => { completeSignIn(verifyNotice.user); showToast('Authentication successful!', 'success'); }}
                disabled={loading}
                className="w-full p-[14px] text-[15px] font-bold text-white bg-[#147A84] border-none rounded-[10px] cursor-pointer transition-all hover:bg-[#0E5C63] active:translate-y-px disabled:opacity-50 flex justify-center items-center gap-2 shadow-[0_4px_10px_rgba(22,133,143,0.3)]"
              >
                <span>{t('auth.continueToApp')}</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          ) : step === 1 ? (
            <>
            <div className="relative flex bg-slate-100 p-1 rounded-xl mb-6 shadow-xs border border-slate-200" role="tablist" aria-label="Sign-in method">
              <span aria-hidden="true" className="tab-slide absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg bg-[#147A84] shadow-xs" style={{ transform: method === 'phone' ? 'translateX(100%)' : 'translateX(0)' }} />
              <button
                onClick={() => { setMethod('email'); setError(null); setNotice(null); }}
                className={`relative z-10 flex-1 min-h-[44px] py-2.5 text-sm font-bold rounded-lg transition-colors btn-press ${
                  method === 'email' ? 'text-white' : 'text-[#6b6b6b] hover:text-[#1f1f1f]'
                }`}
                type="button"
                role="tab"
                aria-selected={method === 'email'}
              >
                {t('auth.methodEmail')}
              </button>
              <button
                onClick={() => { if (!phoneAuthEnabled) return; setMethod('phone'); setError(null); setNotice(null); }}
                disabled={!phoneAuthEnabled}
                aria-disabled={!phoneAuthEnabled}
                className={`relative z-10 flex-1 min-h-[44px] py-2.5 px-1 text-sm font-bold rounded-lg transition-colors btn-press flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 ${
                  method === 'phone' ? 'text-white' : 'text-[#6b6b6b] hover:text-[#1f1f1f]'
                } ${!phoneAuthEnabled ? 'opacity-60 cursor-not-allowed hover:text-[#6b6b6b]' : ''}`}
                type="button"
                role="tab"
                aria-selected={method === 'phone'}
              >
                {t('auth.methodPhone')}
                {!phoneAuthEnabled && (
                  <span className="align-middle whitespace-nowrap text-xs font-extrabold uppercase tracking-wide bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full">
                    {t('auth.comingSoon')}
                  </span>
                )}
              </button>
            </div>
            {!phoneAuthEnabled && (
              <p role="status" className="mb-4 -mt-2 text-[13px] font-semibold text-[#595959]">
                {t('auth.phoneComingSoon')}
              </p>
            )}
            {method === 'email' ? (
            <form key="email" onSubmit={handleEmailAuth} className="tab-panel-enter space-y-[18px]">
              {nameFields}
              <div className="text-left">
                <label htmlFor="auth-email" className="block text-[13px] font-semibold text-[#444] mb-1.5">
                  {t('auth.email')}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  className="w-full p-[13px_14px] text-[15px] text-[#222] border-[1.5px] border-[#e0e0e0] rounded-[10px] outline-hidden bg-[#fafafa] focus:border-[#147A84] focus:bg-white focus:ring-4 focus:ring-[#147A84]/25"
                  required
                />
              </div>
              <div className="text-left">
                <label htmlFor="auth-password" className="block text-[13px] font-semibold text-[#444] mb-1.5">
                  {t('auth.password')}
                </label>
                <div className="flex items-center rounded-[10px] border-[1.5px] border-[#e0e0e0] bg-[#fafafa] focus-within:border-[#147A84] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#147A84]/25 overflow-hidden transition-all">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full p-[13px_14px] text-[15px] text-[#222] outline-hidden bg-transparent"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                    className="min-w-[44px] min-h-[44px] px-3 py-[13px] text-[#595959] hover:text-[#1f1f1f] transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {authMode === 'signup' && (
                  <p className="mt-1.5 text-[12px] text-[#6b6b6b]">{t('auth.passwordHint')}</p>
                )}
                {authMode === 'login' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={loading}
                    className="mt-1 min-h-[44px] px-1 text-sm font-bold text-[#0E5C63] hover:underline disabled:opacity-50"
                  >
                    {t('auth.forgotPassword')}
                  </button>
                )}
              </div>
              {consentBlock}
              <button
                type="submit"
                disabled={loading}
                className="min-h-[44px] w-full p-[14px] text-[15px] font-bold text-white bg-[#147A84] border-none rounded-[10px] cursor-pointer transition-all hover:bg-[#0E5C63] active:translate-y-px disabled:opacity-50 mt-1.5 flex justify-center items-center gap-2 shadow-[0_4px_10px_rgba(22,133,143,0.3)]"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{authMode === 'signup' ? t('common.signup') : t('common.login')}</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
            </form>
            ) : (
            <form onSubmit={handleSendOtp} className="space-y-[18px]">
              {nameFields}
              <div className="text-left">
                <label htmlFor="auth-phone" className="block text-[13px] font-semibold text-[#444] mb-1.5">
                  {t('auth.phone')}
                </label>
                <div className="flex items-center rounded-[10px] border-[1.5px] border-[#e0e0e0] bg-[#fafafa] focus-within:border-[#147A84] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#147A84]/25 overflow-hidden transition-all">
                  <span className="px-3 py-[13px] text-[#444] font-semibold text-[15px] border-r border-[#e0e0e0] flex items-center gap-1.5 bg-gray-50/50">
                    <span className="text-base">🇳🇬</span> +234
                  </span>
                  <input
                    id="auth-phone"
                    type="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                    placeholder={t('auth.phonePlaceholder')}
                    className="w-full p-[13px_14px] text-[15px] text-[#222] outline-hidden bg-transparent"
                    maxLength={11}
                    autoFocus
                  />
                </div>
              </div>

              {consentBlock}

              <button
                type="submit"
                disabled={loading}
                className="min-h-[44px] w-full p-[14px] text-[15px] font-bold text-white bg-[#147A84] border-none rounded-[10px] cursor-pointer transition-all hover:bg-[#0E5C63] active:translate-y-px disabled:opacity-50 mt-1.5 flex justify-center items-center gap-2 shadow-[0_4px_10px_rgba(22,133,143,0.3)]"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{t('auth.sendCode')}</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>
            </form>
            )}
            </>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-[18px]">
              <div className="text-left">
                <label htmlFor="auth-otp" className="block text-[13px] font-semibold text-[#444] mb-1.5 text-center">
                  {t('auth.enterSixDigitCode')}
                </label>
                <input
                  id="auth-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="• • • • • •"
                  className="w-full p-[13px_14px] text-center text-2xl tracking-[0.4em] font-bold text-[#222] border-[1.5px] border-[#e0e0e0] rounded-[10px] outline-hidden bg-[#fafafa] transition-all focus:border-[#147A84] focus:bg-white focus:ring-4 focus:ring-[#147A84]/25"
                  maxLength={6}
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-between text-[13px] text-[#6b6b6b] mt-[18px]">
                <button
                  type="button"
                  onClick={() => { setStep(1); setOtp(''); setError(null); }}
                  className="hover:text-[#1f1f1f] transition-colors"
                >
                  {t('auth.changeNumber')}
                </button>
                {timer > 0 ? (
                  <span>{t('auth.resendIn', { seconds: timer })}</span>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={loading}
                    className="min-h-[44px] font-bold hover:text-[#1f1f1f] flex items-center gap-1 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className="w-3 h-3" /> {t('auth.resendCode')}
                  </button>
                )}
              </div>

              <Turnstile key={turnstileKey} action="auth" />

              <button
                type="submit"
                disabled={loading || otp.length < 6}
                className="min-h-[44px] w-full p-[14px] text-[15px] font-bold text-white bg-[#147A84] border-none rounded-[10px] cursor-pointer transition-all hover:bg-[#0E5C63] active:translate-y-px disabled:opacity-50 mt-1.5 flex justify-center items-center gap-2 shadow-[0_4px_10px_rgba(22,133,143,0.3)]"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{t('auth.verify')}</span>
                    <ShieldCheck className="w-5 h-5" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </main>

      <footer className="p-4 text-center text-xs text-white/80 flex items-center justify-center gap-1.5 relative z-20">
        <ShieldCheck className="w-4 h-4" />
        <span>Protected job payments • Life Camp, Abuja</span>
      </footer>
    </div>
  );
}
