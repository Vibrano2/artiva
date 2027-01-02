import React, { useEffect, useRef, useState } from 'react';
import { Header } from '../components/Header';
import { ArtivaLogo } from '../components/ArtivaLogo';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { OfflineBanner } from '../components/OfflineBanner';
import { Turnstile } from '../components/Turnstile';
import { LocationFields } from '../components/LocationFields';
import {
  ArrowRight,
  Eye,
  EyeOff,
  LockKeyhole,
  MailCheck,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithCustomToken,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import { auth } from '../config/firebase';
import { usePhoneAuthStatus } from '../hooks/usePhoneAuthStatus';
import { ADMIN_HOST_LABELS, currentAdminHostKind } from '../utils/adminHost';
import {
  formatAuthError,
  formatNigerianPhoneNumber,
  phoneOtpErrorMessage,
} from '../utils/authUtils';

/**
 * Public sign-in is phone-number only (owner direction, 2026-12-29):
 * no email, password, Google or Apple option on myartiva.app.
 * Email/password remains only on admin.myartiva.app and
 * superadmin.myartiva.app, where allocated admins sign in. An invited
 * admin creates their account there, verifies email, then allocated
 * roles apply on sign-in.
 */
export function AuthScreen({ role = 'client', initialMode = 'signup' }) {
  const { navigateTo, setCurrentUser, setUserRole, showToast, t } = useApp();
  const adminKind = currentAdminHostKind();
  const isAdminHost = Boolean(adminKind);

  const [authMode, setAuthMode] = useState(isAdminHost ? 'login' : initialMode);
  const [step, setStep] = useState(1);
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [signupLocation, setSignupLocation] = useState({ city: '', area: '' });
  const [otp, setOtp] = useState('');
  const [ndprConsent, setNdprConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [timer, setTimer] = useState(0);
  const [sentPhone, setSentPhone] = useState('');
  const [phoneAuthEnabled, setPhoneAuthEnabled] = usePhoneAuthStatus();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState(null);
  const timerRef = useRef(null);
  const [turnstileKey, setTurnstileKey] = useState(0);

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
    if (isAdminHost || authMode !== 'signup') {
      return ApiService.verifyFirebaseToken(token, role);
    }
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
      location: signupLocation.city.trim()
        ? { city: signupLocation.city.trim(), area: signupLocation.area.trim() }
        : null,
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

  const handleSendOtp = async (event) => {
    if (event) event.preventDefault();
    if (isAdminHost) return;
    setError(null);
    setNotice(null);

    if (phoneAuthEnabled !== true) {
      setError(t('auth.smsNotConfigured'));
      return;
    }

    const { formatted, isValid } = formatNigerianPhoneNumber(
      step === 2 && sentPhone ? sentPhone : phone,
    );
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
      setStep(2);
      showToast(t('auth.codeSentTo', { phone: formatted }), 'success');
      startTimer();
    } catch (err) {
      if (err?.code === 'SMS_NOT_CONFIGURED' || err?.status === 503) {
        setPhoneAuthEnabled(false);
        setStep(1);
      } else if (err?.code === 'OTP_COOLDOWN') {
        setSentPhone(formatted);
        setStep(2);
        startTimer();
      }
      setError(phoneOtpErrorMessage(err, t) || formatAuthError(err));
    } finally {
      setLoading(false);
      setTurnstileKey((key) => key + 1);
    }
  };

  const handleVerifyOtp = async (event) => {
    if (event) event.preventDefault();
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
        firebaseUser = auth.currentUser;
      } else {
        throw new Error(t('auth.smsNotConfigured'));
      }
      const syncRes = await syncFirebaseUser(firebaseUser);
      completeSignIn(syncRes.user);
      showToast('Authentication successful!', 'success');
    } catch (err) {
      setError(phoneOtpErrorMessage(err, t) || formatAuthError(err));
    } finally {
      setLoading(false);
      setTurnstileKey((key) => key + 1);
    }
  };

  const handleEmailLogin = async (event) => {
    if (event) event.preventDefault();
    if (!isAdminHost) return;
    setError(null);
    setNotice(null);

    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError(t('auth.invalidEmail'));
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      let result;
      if (authMode === 'signup') {
        result = await createUserWithEmailAndPassword(auth, address, password);
      } else {
        try {
          // Backend-mediated sign-in so failed attempts count toward
          // account lockout server-side (docs/ACCOUNT_LOCKOUT.md).
          const data = await ApiService.emailLogin(address, password);
          result = await signInWithCustomToken(auth, data.customToken);
        } catch (err) {
          if (err?.code !== 'EMAIL_LOGIN_NOT_CONFIGURED') throw err;
          // Server gate not configured yet: legacy direct sign-in so
          // admins are never locked out by a missing env value.
          result = await signInWithEmailAndPassword(auth, address, password);
        }
      }
      if (authMode === 'signup') await sendEmailVerification(result.user);
      const syncRes = await syncFirebaseUser(result.user);
      if (!result.user.emailVerified) {
        setVerifyNotice({ user: syncRes.user, email: address });
      } else {
        completeSignIn(syncRes.user);
        showToast('Authentication successful!', 'success');
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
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
    if (!isAdminHost) return;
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
      if (err?.code && err.code !== 'auth/user-not-found') {
        setError(formatAuthError(err));
        setLoading(false);
        return;
      }
    }
    setLoading(false);
    setNotice(t('auth.resetSent'));
  };

  const consentBlock = (
    <>
      <div className="flex items-start gap-3 select-none p-2 min-h-[44px] rounded-xl hover:bg-slate-50 transition-colors text-left">
        <input
          id="auth-ndpr-consent"
          type="checkbox"
          checked={ndprConsent}
          onChange={(event) => setNdprConsent(event.target.checked)}
          className="w-5 h-5 mt-0.5 accent-[#147A84] flex-shrink-0"
        />
        <span className="text-sm text-[#444] leading-6">
          <label htmlFor="auth-ndpr-consent" className="cursor-pointer">I agree to</label>{' '}
          <a href="/terms" onClick={(event) => { event.preventDefault(); navigateTo('terms'); }} className="font-bold underline text-[#0E5C63] inline-block py-2 -my-2">Artiva&apos;s Terms</a>
          {' '}and{' '}
          <a href="/privacy" onClick={(event) => { event.preventDefault(); navigateTo('privacy'); }} className="font-bold underline text-[#0E5C63] inline-block py-2 -my-2">Privacy Policy</a>.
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
          onChange={(event) => setFirstName(event.target.value)}
          autoComplete="given-name"
          maxLength={80}
          className="input-field mt-1.5"
          required
        />
      </label>
      <label className="text-[13px] font-semibold text-[#444]">
        {t('auth.lastName')}
        <input
          type="text"
          value={lastName}
          onChange={(event) => setLastName(event.target.value)}
          autoComplete="family-name"
          maxLength={80}
          className="input-field mt-1.5"
          required
        />
      </label>
    </div>
  );

  const locationFields = authMode === 'signup' && role === 'client' && (
    <LocationFields
      city={signupLocation.city}
      area={signupLocation.area}
      onChange={setSignupLocation}
      showNote
    />
  );

  const title = isAdminHost
    ? ADMIN_HOST_LABELS[adminKind]
    : step === 2
      ? t('auth.enterCode')
      : authMode === 'signup'
        ? t('auth.signupTitle')
        : t('auth.loginTitle');

  const body = isAdminHost
    ? t(adminKind === 'superadmin' ? 'auth.superAdminLoginBody' : 'auth.adminLoginBody')
    : step === 2
      ? (sentPhone ? t('auth.codeSentTo', { phone: sentPhone }) : t('auth.otpSent'))
      : t('auth.phoneOnlyBody');

  const primaryButtonClass = 'min-h-[52px] w-full px-5 py-3.5 text-[15px] font-extrabold text-white bg-[#0E5C63] border-none rounded-2xl cursor-pointer transition-all hover:bg-[#0B4A50] active:translate-y-px disabled:opacity-50 flex justify-center items-center gap-2 shadow-[0_10px_24px_rgba(14,92,99,0.24)]';

  return (
    <div className="min-h-screen bg-[#06151F] flex flex-col justify-between relative overflow-hidden">
      <div aria-hidden="true" className="absolute -top-28 -right-24 w-72 h-72 rounded-full bg-[#0E5C63]" />
      <div aria-hidden="true" className="absolute top-40 -left-36 w-80 h-80 rounded-full bg-[#0A2E3A]" />
      <div aria-hidden="true" className="absolute bottom-16 right-8 w-20 h-20 rounded-full bg-[#F5B700]" />

      <div className="relative z-30">
        <Header backTo={isAdminHost ? undefined : 'home'} />
      </div>

      <div className="relative z-30">
        <OfflineBanner onRetry={isAdminHost ? handleEmailLogin : step === 2 ? handleVerifyOtp : handleSendOtp} />
      </div>

      <main className="max-w-md mx-auto w-full px-4 py-8 flex-1 flex flex-col justify-center relative z-20">
        <section className="relative overflow-hidden bg-white p-6 sm:p-8 shadow-2xl rounded-[28px] text-center">
          <div aria-hidden="true" className="absolute top-0 left-0 right-0 h-1.5 flex">
            <span className="w-2/3 bg-[#0E5C63]" />
            <span className="w-1/3 bg-[#F5B700]" />
          </div>

          <div className="mb-6 flex flex-col items-center pt-2">
            <div className="mb-4">
              <ArtivaLogo size="md" showWordmark={false} />
            </div>
            {isAdminHost && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3C4] text-[#6B4E00] px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.14em]">
                <LockKeyhole className="w-3.5 h-3.5" />
                {t('auth.adminAccess')}
              </span>
            )}
            <h1 className="mt-4 text-[28px] leading-tight text-[#0E3B40] tracking-tight font-extrabold">
              {title}
            </h1>
            <p className="mt-2 text-[14px] leading-6 text-[#595959] max-w-sm">
              {body}
            </p>
          </div>

          {error && (
            <div key={error} role="alert" className="shake mb-4 p-3.5 bg-red-50 border border-red-200 text-red-800 text-xs font-semibold rounded-xl text-left">
              <p>{error}</p>
            </div>
          )}

          {notice && (
            <div role="status" className="mb-4 p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-xl text-left">
              <p>{notice}</p>
            </div>
          )}

          {verifyNotice ? (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-2 text-center">
                <MailCheck className="w-10 h-10 text-[#147A84]" />
                <h2 className="text-[18px] font-bold text-[#1f1f1f]">{t('auth.verifyEmailTitle')}</h2>
                <p className="text-[14px] leading-6 text-[#595959]">
                  {t('auth.verifyEmailBody', { email: verifyNotice.email })}
                </p>
              </div>
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={loading}
                className="min-h-[48px] w-full px-5 py-3 text-[15px] font-bold text-[#0E5C63] bg-white border-[1.5px] border-[#147A84] rounded-2xl cursor-pointer transition-all hover:bg-[#147A84]/5 disabled:opacity-50 flex justify-center items-center gap-2"
              >
                {loading ? (
                  <span className="w-5 h-5 border-2 border-[#147A84] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <span>{t('auth.resendVerification')}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => { completeSignIn(verifyNotice.user); showToast('Authentication successful!', 'success'); }}
                disabled={loading}
                className={primaryButtonClass}
              >
                <span>{t('auth.continueToApp')}</span>
                <ArrowRight className="w-5 h-5 text-[#F5B700]" />
              </button>
            </div>
          ) : isAdminHost ? (
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div className="text-left">
                <label htmlFor="auth-email" className="block text-[13px] font-semibold text-[#444] mb-1.5">
                  {t('auth.email')}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  className="input-field mt-1.5"
                  required
                  autoFocus
                />
              </div>
              <div className="text-left">
                <label htmlFor="auth-password" className="block text-[13px] font-semibold text-[#444] mb-1.5">
                  {t('auth.password')}
                </label>
                <div className="flex items-center rounded-2xl border-[1.5px] border-[#d9e2e3] bg-[#fafafa] focus-within:border-[#147A84] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#147A84]/20 overflow-hidden transition-all">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="w-full p-[14px] text-[15px] text-[#222] outline-hidden bg-transparent"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                    className="min-w-[48px] min-h-[48px] px-3 text-[#595959] hover:text-[#1f1f1f] transition-colors flex items-center justify-center"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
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
              <button type="submit" disabled={loading} className={primaryButtonClass}>
                {loading ? (
                  <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{authMode === 'signup' ? 'Create admin account' : t('common.login')}</span>
                    <ArrowRight className="w-5 h-5 text-[#F5B700]" />
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode(authMode === 'signup' ? 'login' : 'signup'); setError(null); }}
                className="w-full min-h-[44px] text-sm font-bold text-[#0E5C63] hover:underline"
              >
                {authMode === 'signup' ? 'Already have an admin account? Login' : 'Invited admin? Create your account'}
              </button>
            </form>
          ) : step === 1 ? (
            <>
              <div className="relative flex bg-slate-100 p-1 rounded-2xl mb-6 border border-slate-200">
                <span
                  aria-hidden="true"
                  className="tab-slide absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-[#0E5C63] shadow-xs"
                  style={{ transform: authMode === 'login' ? 'translateX(100%)' : 'translateX(0)' }}
                />
                <button
                  onClick={() => { setAuthMode('signup'); setError(null); setNotice(null); }}
                  className={`relative z-10 flex-1 min-h-[48px] py-2.5 text-sm font-extrabold rounded-xl transition-colors btn-press ${
                    authMode === 'signup' ? 'text-white' : 'text-[#6b6b6b] hover:text-[#1f1f1f]'
                  }`}
                  type="button"
                >
                  {t('common.signup')}
                </button>
                <button
                  onClick={() => { setAuthMode('login'); setError(null); setNotice(null); }}
                  className={`relative z-10 flex-1 min-h-[48px] py-2.5 text-sm font-extrabold rounded-xl transition-colors btn-press ${
                    authMode === 'login' ? 'text-white' : 'text-[#6b6b6b] hover:text-[#1f1f1f]'
                  }`}
                  type="button"
                >
                  {t('common.login')}
                </button>
              </div>

              {phoneAuthEnabled === null ? (
                <div role="status" className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-8 text-center">
                  <span className="mx-auto block w-8 h-8 border-[3px] border-[#147A84] border-t-transparent rounded-full animate-spin" />
                  <p className="mt-4 text-sm font-bold text-[#0E3B40]">{t('auth.phoneChecking')}</p>
                </div>
              ) : phoneAuthEnabled === false ? (
                <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-6 text-center">
                  <MessageSquareText className="mx-auto w-9 h-9 text-[#8A6500]" />
                  <h2 className="mt-3 text-lg font-extrabold text-[#0E3B40]">{t('auth.phoneUnavailableTitle')}</h2>
                  <p className="mt-2 text-sm leading-6 text-[#595959]">{t('auth.phoneUnavailableBody')}</p>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="mt-5 min-h-[48px] w-full px-5 py-3 rounded-2xl bg-[#0E5C63] text-white font-extrabold flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4 text-[#F5B700]" />
                    {t('auth.tryAgain')}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSendOtp} className="space-y-4">
                  {nameFields}
                  {locationFields}
                  <div className="text-left">
                    <label htmlFor="auth-phone" className="block text-[13px] font-semibold text-[#444] mb-1.5">
                      {t('auth.phone')}
                    </label>
                    <div className="flex items-stretch rounded-2xl border-[1.5px] border-[#d9e2e3] bg-[#fafafa] focus-within:border-[#147A84] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#147A84]/20 overflow-hidden transition-all">
                      <span className="px-3.5 flex items-center gap-2 text-[#0E3B40] font-extrabold text-[15px] border-r border-[#d9e2e3] bg-[#EEF5F5]">
                        <span className="rounded-md bg-[#0E5C63] px-1.5 py-0.5 text-[10px] tracking-wider text-white">NG</span>
                        +234
                      </span>
                      <input
                        id="auth-phone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={phone}
                        onChange={(event) => setPhone(event.target.value.replace(/\D/g, '').slice(0, 11))}
                        placeholder={t('auth.phonePlaceholder')}
                        className="w-full min-w-0 p-[14px] text-[17px] font-semibold tracking-wide text-[#222] outline-hidden bg-transparent"
                        maxLength={11}
                        autoFocus={authMode === 'login'}
                        required
                      />
                    </div>
                    <p className="mt-2 text-[12px] leading-5 text-[#6b6b6b]">{t('auth.phoneHelper')}</p>
                  </div>

                  <div className="flex items-center justify-center gap-2 rounded-xl bg-[#EEF5F5] px-3 py-2.5 text-[12px] font-bold text-[#0E3B40]">
                    <ShieldCheck className="w-4 h-4 flex-shrink-0 text-[#147A84]" />
                    {t('auth.secureSmsCode')}
                  </div>

                  {consentBlock}

                  <button type="submit" disabled={loading} className={primaryButtonClass}>
                    {loading ? (
                      <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <>
                        <span>{t('auth.sendCode')}</span>
                        <ArrowRight className="w-5 h-5 text-[#F5B700]" />
                      </>
                    )}
                  </button>
                </form>
              )}
            </>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="mx-auto flex w-14 h-14 items-center justify-center rounded-2xl bg-[#EEF5F5]">
                <MessageSquareText className="w-7 h-7 text-[#0E5C63]" />
              </div>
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
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="------"
                  className="w-full p-[14px] text-center text-[28px] tracking-[0.38em] font-extrabold text-[#0E3B40] border-[1.5px] border-[#d9e2e3] rounded-2xl outline-hidden bg-[#fafafa] transition-all focus:border-[#147A84] focus:bg-white focus:ring-4 focus:ring-[#147A84]/20"
                  maxLength={6}
                  autoFocus
                />
                <p className="mt-2 text-center text-[12px] text-[#6b6b6b]">{t('auth.otpExpires')}</p>
              </div>

              <div className="flex items-center justify-between gap-3 text-[13px] text-[#6b6b6b]">
                <button
                  type="button"
                  onClick={() => { setStep(1); setOtp(''); setError(null); }}
                  className="min-h-[44px] font-bold hover:text-[#1f1f1f] transition-colors"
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
                    className="min-h-[44px] font-bold text-[#0E5C63] hover:text-[#1f1f1f] flex items-center gap-1 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> {t('auth.resendCode')}
                  </button>
                )}
              </div>

              <Turnstile key={turnstileKey} action="auth" />

              <button
                type="submit"
                disabled={loading || otp.length < 6}
                className={primaryButtonClass}
              >
                {loading ? (
                  <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{t('auth.verify')}</span>
                    <ShieldCheck className="w-5 h-5 text-[#F5B700]" />
                  </>
                )}
              </button>
            </form>
          )}
        </section>
      </main>

      <footer className="p-4 text-center text-xs text-white/80 flex items-center justify-center gap-1.5 relative z-20">
        <ShieldCheck className="w-4 h-4" />
        <span>Protected job payments • Nigeria, starting in Life Camp, Abuja</span>
      </footer>
    </div>
  );
}
