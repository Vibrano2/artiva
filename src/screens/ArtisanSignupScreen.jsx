import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, FileText, KeyRound, RefreshCw, Upload } from 'lucide-react';
import { signInWithCustomToken } from 'firebase/auth';
import { Header } from '../components/Header';
import { OfflineBanner } from '../components/OfflineBanner';
import { Turnstile } from '../components/Turnstile';
import { useApp } from '../context/AppContext';
import { auth } from '../config/firebase';
import { usePhoneAuthStatus } from '../hooks/usePhoneAuthStatus';
import { ApiService, ALL_TRADES, TradeServicesMap } from '../services';
import { LocationFields } from '../components/LocationFields';
import { BankAccountFields, bankFieldsReady } from '../components/BankAccountFields';
import { formatAuthError, formatNigerianPhoneNumber, phoneOtpErrorMessage } from '../utils/authUtils';

const WORK_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ID_TYPES = new Set(['image/jpeg', 'image/png', 'application/pdf']);

function Field({ label, children }) {
  return <label className="block text-xs font-bold text-[#0E3B40]">{label}{children}</label>;
}

const inputClass = 'mt-2 w-full p-3 border border-slate-200 rounded-xl bg-white font-normal focus:outline-hidden focus:border-[#147A84]';

export function ArtisanSignupScreen() {
  const { currentUser, navigateTo, setCurrentUser, setUserRole, showToast, t } = useApp();
  const [step, setStep] = useState(1);
  const [firstName, setFirstName] = useState(currentUser?.first_name || '');
  const [lastName, setLastName] = useState(currentUser?.last_name || '');
  const [phone, setPhone] = useState(currentUser?.phoneNumber || currentUser?.phone || '');
  const [experienceYears, setExperienceYears] = useState('');
  const [location, setLocation] = useState(() => ({ city: currentUser?.location?.city || '', area: currentUser?.location?.area || '' }));
  const [trade, setTrade] = useState(ALL_TRADES[0]);
  const [services, setServices] = useState([]);
  const [tagline, setTagline] = useState('');
  const [nin, setNin] = useState('');
  const [idDocument, setIdDocument] = useState(null);
  const [workPhotos, setWorkPhotos] = useState([]);
  const [banks, setBanks] = useState([]);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [bankConfirmed, setBankConfirmed] = useState(false);
  // E.164 number the current code was sent to / already verified, so
  // resend and re-entry after going back target the right number.
  const [sentPhone, setSentPhone] = useState('');
  const [verifiedPhone, setVerifiedPhone] = useState('');
  const [phoneAuthEnabled, setPhoneAuthEnabled] = usePhoneAuthStatus();
  const [otp, setOtp] = useState('');
  const [timer, setTimer] = useState(0);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const timerRef = useRef(null);
  // Turnstile tokens are single-use; remount for a fresh one per attempt.
  const [turnstileKey, setTurnstileKey] = useState(0);

  const availableServices = TradeServicesMap[trade] || [];

  useEffect(() => () => window.clearInterval(timerRef.current), []);

  useEffect(() => {
    setServices((current) => current.filter((service) => availableServices.includes(service)));
  }, [trade]);

  useEffect(() => {
    if (step !== 4 || banks.length) return;
    ApiService.getBanks()
      .then(setBanks)
      .catch((loadError) => setError(loadError.message || 'Supported banks could not be loaded.'));
  }, [step, banks.length]);

  const startTimer = () => {
    window.clearInterval(timerRef.current);
    setTimer(60);
    timerRef.current = window.setInterval(() => {
      setTimer((current) => {
        if (current <= 1) {
          window.clearInterval(timerRef.current);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
  };

  const sendOtp = async () => {
    setError('');
    if (phoneAuthEnabled !== true) {
      setError(t('auth.smsNotConfigured'));
      return;
    }
    const { formatted, isValid } = formatNigerianPhoneNumber(step === 2 && sentPhone ? sentPhone : phone);
    if (firstName.trim().length < 2 || lastName.trim().length < 2) {
      setError('Enter first and last names with at least two characters each.');
      return;
    }
    if (!Number.isInteger(Number(experienceYears)) || Number(experienceYears) < 0 || Number(experienceYears) > 100) {
      setError('Enter valid years of experience from 0 to 100.');
      return;
    }
    if (!location.city.trim()) {
      setError(t('location.locationRequired'));
      return;
    }
    if (!isValid) {
      setError(t('auth.invalidPhone'));
      return;
    }
    // Already verified this number (e.g. went back to edit details):
    // no new code needed.
    if (verifiedPhone === formatted) {
      setPhone(formatted);
      setStep(3);
      return;
    }

    setLoading(true);
    try {
      // Custom OTP backend; apiConfig attaches the Turnstile token and,
      // when already signed in, the Bearer ID token.
      await ApiService.sendPhoneOtp(formatted);
      setSentPhone(formatted);
      setPhone(formatted);
      setOtp('');
      setStep(2);
      startTimer();
      showToast(t('auth.codeSentTo', { phone: formatted }), 'success');
    } catch (sendError) {
      if (sendError?.code === 'SMS_NOT_CONFIGURED' || sendError?.status === 503) {
        setPhoneAuthEnabled(false);
        setStep(1);
      } else if (sendError?.code === 'OTP_COOLDOWN') {
        // A code was sent recently and may still be usable.
        setSentPhone(formatted);
        setPhone(formatted);
        setStep(2);
        startTimer();
      }
      setError(phoneOtpErrorMessage(sendError, t) || formatAuthError(sendError));
    } finally {
      setLoading(false);
      setTurnstileKey((key) => key + 1);
    }
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { formatted, isValid } = formatNigerianPhoneNumber(sentPhone || phone);
      if (!isValid) throw new Error(t('auth.invalidPhone'));
      // Signed in: fetchWithAuth sends the Bearer ID
      // token and the backend links the number to that account.
      // Signed out: it returns a Firebase custom token to sign in with.
      const data = await ApiService.verifyPhoneOtp(formatted, otp);
      if (data?.linked) {
        // Pick up the linked number on the Firebase user if the backend
        // set it there, and refresh the profile (phone now on record).
        try { await auth.currentUser?.reload(); } catch { /* backend record still carries the link */ }
        try {
          const user = await ApiService.getMe();
          setCurrentUser(user);
          setUserRole(user.role);
        } catch { /* keep the existing session; registration submit re-checks */ }
      } else if (data?.customToken) {
        const credential = await signInWithCustomToken(auth, data.customToken);
        const response = await ApiService.verifyFirebaseToken(await credential.user.getIdToken(), 'artisan');
        if (!response.user?.uid) throw new Error('Your account could not be verified.');
        setCurrentUser(response.user);
        // Truthful role: an existing client account keeps 'client' until
        // the artisan registration below is submitted and approved.
        setUserRole(response.user.role);
      } else {
        throw new Error(t('auth.smsNotConfigured'));
      }
      setVerifiedPhone(formatted);
      setPhone(formatted);
      setStep(3);
      showToast(t('auth.phoneVerified'), 'success');
    } catch (verifyError) {
      setError(phoneOtpErrorMessage(verifyError, t) || formatAuthError(verifyError));
    } finally {
      setLoading(false);
      setTurnstileKey((key) => key + 1);
    }
  };

  // Manual pilot fallback: an already signed-in artisan registers into
  // pending verification if SMS is unavailable; owner checks phone/ID by
  // call/WhatsApp and an admin approves with attestation. Not SMS-verified.
  const continuePilot = () => {
    setError('');
    if (!currentUser) { navigateTo('auth'); return; }
    if (firstName.trim().length < 2 || lastName.trim().length < 2) return setError('Enter first and last names with at least two characters each.');
    if (!Number.isInteger(Number(experienceYears)) || Number(experienceYears) < 0 || Number(experienceYears) > 100) return setError('Enter valid years of experience from 0 to 100.');
    if (!location.city.trim()) return setError(t('location.locationRequired'));
    const { formatted, isValid } = formatNigerianPhoneNumber(phone);
    if (!isValid) return setError(t('auth.invalidPhone'));
    setPhone(formatted);
    setStep(3);
  };

  const continueProfile = () => {
    setError('');
    if (!services.length) return setError('Select at least one service.');
    if (tagline.trim().length < 5) return setError('Write a professional tagline of at least five characters.');
    setStep(4);
  };

  const selectId = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!ID_TYPES.has(file.type) || file.size > 10 * 1024 * 1024) {
      event.target.value = '';
      setIdDocument(null);
      setError('Identity document must be one JPEG, PNG, or PDF no larger than 10 MB.');
      return;
    }
    setError('');
    setIdDocument(file);
  };

  const selectWorkPhotos = (event) => {
    const files = Array.from(event.target.files || []);
    if (files.length < 3 || files.length > 5 || files.some((file) => !WORK_TYPES.has(file.type) || file.size > 5 * 1024 * 1024)) {
      event.target.value = '';
      setWorkPhotos([]);
      setError('Choose 3 to 5 JPEG, PNG, or WebP work photos, each no larger than 5 MB.');
      return;
    }
    setError('');
    setWorkPhotos(files);
  };

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (!/^\d{11}$/.test(nin)) return setError('Enter a valid 11-digit NIN.');
    if (!(idDocument instanceof File)) return setError('Upload a valid identity document.');
    if (workPhotos.length < 3 || workPhotos.length > 5) return setError('Upload 3 to 5 work photos.');
    if (!bankFieldsReady({ accountNumber, bankCode, accountName, confirmed: bankConfirmed })) return setError(t('dashboard.withdrawNameHint'));
    if (!consent) return setError('Accept the Terms and Privacy Policy before submitting.');

    setLoading(true);
    try {
      await ApiService.signupArtisan({
        first_name: firstName,
        last_name: lastName,
        phone,
        experience_years: Number(experienceYears),
        trade,
        services,
        location: { city: location.city.trim(), area: location.area.trim() },
        tagline,
        nin,
        ndpr_consent: consent,
        ...(phoneAuthEnabled === false ? { registration_method: 'manual_pilot' } : {}),
        id_document: idDocument,
        work_photos: workPhotos,
        bank_details: {
          account_name: accountName,
          account_number: accountNumber,
          bank_code: bankCode,
        },
      });
      showToast('Profile submitted for verification.', 'success');
      navigateTo('artisan_pending');
    } catch (submitError) {
      setError(submitError.message || 'Registration could not be submitted.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0E3B40] pb-12">
      <Header title="Artisan registration" backTo="home" />
      <OfflineBanner onRetry={step === 1 ? sendOtp : undefined} />
      <main className="max-w-md mx-auto px-4 py-8">
        <section className="bg-white p-6 rounded-3xl shadow-card space-y-5">
          <div>
            <div className="flex justify-between text-xs font-bold uppercase"><span>Step {step} of 4</span><span className="text-[#147A84]">Secure onboarding</span></div>
            <div className="mt-2 h-2 bg-slate-100 rounded-full overflow-hidden"><div className="stepper-bar h-full bg-[#147A84]" style={{ width: `${step * 25}%` }} /></div>
          </div>
          {error && <p role="alert" className="p-3 rounded-xl bg-red-50 text-red-800 text-xs font-semibold">{error}</p>}

          {step === 1 && phoneAuthEnabled === null && <div role="status" className="space-y-4 py-8 text-center">
            <span className="mx-auto block w-8 h-8 border-[3px] border-[#147A84] border-t-transparent rounded-full animate-spin" />
            <p className="text-sm font-bold text-[#0E3B40]">{t('auth.phoneChecking')}</p>
          </div>}

          {step === 1 && phoneAuthEnabled === false && <div className="space-y-4">
            <span className="inline-block text-[11px] font-extrabold uppercase tracking-wide bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">{currentUser ? 'Pilot onboarding' : t('auth.phoneOnlyEyebrow')}</span>
            <h1 className="text-xl font-extrabold text-[#0E3B40]">{currentUser ? 'Register as a pilot artisan' : t('auth.phoneUnavailableTitle')}</h1>
            <p className="text-sm leading-6 text-slate-600">{currentUser ? 'Phone verification is temporarily unavailable. Complete this pilot profile and Artiva will check your phone and ID manually by call or WhatsApp before approval. You cannot receive jobs until approved.' : t('auth.phoneUnavailableBody')}</p>
            {!currentUser ? (
              <button type="button" onClick={() => window.location.reload()} className="w-full py-3.5 bg-[#0E5C63] text-white font-bold rounded-2xl flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4 text-[#F5B700]" /> {t('auth.tryAgain')}</button>
            ) : (<>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('auth.firstName')}><input value={firstName} onChange={(event) => setFirstName(event.target.value.slice(0, 80))} autoComplete="given-name" className={inputClass} /></Field>
                <Field label={t('auth.lastName')}><input value={lastName} onChange={(event) => setLastName(event.target.value.slice(0, 80))} autoComplete="family-name" className={inputClass} /></Field>
              </div>
              <Field label={t('auth.phone')}><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value.replace(/[^\d+]/g, '').slice(0, 14))} autoComplete="tel" className={inputClass} /></Field>
              <Field label="Years of experience"><input type="number" min="0" max="100" step="1" value={experienceYears} onChange={(event) => setExperienceYears(event.target.value)} className={inputClass} /></Field>
              <div><p className="text-xs font-bold text-[#0E3B40] mb-2">Primary service area</p><LocationFields city={location.city} area={location.area} onChange={setLocation} required /></div>
              <button type="button" onClick={continuePilot} className="w-full py-3.5 bg-[#147A84] text-white font-bold rounded-2xl flex items-center justify-center gap-2">Continue pilot registration <ArrowRight className="w-4 h-4" /></button>
            </>)}
          </div>}

          {step === 1 && phoneAuthEnabled === true && <div className="space-y-4">
            <h1 className="text-xl font-extrabold text-[#0E3B40]">Contact details</h1>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('auth.firstName')}><input value={firstName} onChange={(event) => setFirstName(event.target.value.slice(0, 80))} autoComplete="given-name" className={inputClass} /></Field>
              <Field label={t('auth.lastName')}><input value={lastName} onChange={(event) => setLastName(event.target.value.slice(0, 80))} autoComplete="family-name" className={inputClass} /></Field>
            </div>
            <Field label={t('auth.phone')}><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value.replace(/[^\d+]/g, '').slice(0, 14))} autoComplete="tel" className={inputClass} /></Field>
            <Field label="Years of experience"><input type="number" min="0" max="100" step="1" value={experienceYears} onChange={(event) => setExperienceYears(event.target.value)} className={inputClass} /></Field>
            <div><p className="text-xs font-bold text-[#0E3B40] mb-2">Primary service area</p><LocationFields city={location.city} area={location.area} onChange={setLocation} required /></div>
            <Turnstile key={turnstileKey} action="auth" />
            <button type="button" onClick={sendOtp} disabled={loading} className="w-full py-3.5 bg-[#147A84] text-white font-bold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-50">{t('auth.sendCode')} <ArrowRight className="w-4 h-4" /></button>
          </div>}

          {step === 2 && <form onSubmit={verifyOtp} className="space-y-4">
            <h1 className="text-xl font-extrabold text-[#0E3B40]">{t('auth.enterCode')}</h1>
            <p className="text-xs text-slate-500">{sentPhone ? t('auth.codeSentTo', { phone: sentPhone }) : t('auth.otpSent')}</p>
            <input value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className={`${inputClass} text-center text-2xl tracking-[0.35em]`} />
            <div className="flex justify-between text-xs">
              <button type="button" onClick={() => { setStep(1); setOtp(''); setError(''); }} className="font-bold text-slate-600">{t('auth.changeNumber')}</button>
              {timer ? <span className="text-slate-500">{t('auth.resendIn', { seconds: timer })}</span> : <button type="button" onClick={sendOtp} disabled={loading} className="font-bold text-[#147A84] flex gap-1 disabled:opacity-50"><RefreshCw className="w-3 h-3" /> {t('auth.resendCode')}</button>}
            </div>
            <Turnstile key={turnstileKey} action="auth" />
            <button type="submit" disabled={loading || otp.length !== 6} className="w-full py-3.5 bg-[#147A84] text-white font-bold rounded-2xl flex items-center justify-center gap-2 disabled:opacity-50"><KeyRound className="w-4 h-4" /> {t('auth.verify')}</button>
          </form>}

          {step === 3 && <div className="space-y-4">
            <h1 className="text-xl font-extrabold text-[#0E3B40]">Trade profile</h1>
            <Field label="Primary trade"><select value={trade} onChange={(event) => setTrade(event.target.value)} className={inputClass}>{ALL_TRADES.map((item) => <option key={item}>{item}</option>)}</select></Field>
            <fieldset><legend className="text-xs font-bold text-[#0E3B40]">Services</legend><div className="flex flex-wrap gap-2 mt-2">{availableServices.map((service) => <button type="button" key={service} onClick={() => setServices((current) => current.includes(service) ? current.filter((item) => item !== service) : [...current, service])} className={`px-3 py-2 rounded-full text-xs font-bold border ${services.includes(service) ? 'bg-[#147A84] text-white border-[#147A84]' : 'bg-white text-slate-600 border-slate-200'}`}>{service}</button>)}</div></fieldset>
            <Field label="Professional tagline"><textarea value={tagline} onChange={(event) => setTagline(event.target.value.slice(0, 100))} minLength={5} maxLength={100} rows={3} className={inputClass} /></Field>
            <div className="flex gap-2"><button type="button" onClick={() => setStep(1)} className="w-1/3 py-3.5 bg-slate-100 rounded-2xl font-bold">Back</button><button type="button" onClick={continueProfile} className="w-2/3 py-3.5 bg-[#147A84] text-white rounded-2xl font-bold">Continue</button></div>
          </div>}

          {step === 4 && <form onSubmit={submit} className="space-y-4">
            <h1 className="text-xl font-extrabold text-[#0E3B40]">Identity and payout</h1>
            <Field label="11-digit NIN"><input value={nin} onChange={(event) => setNin(event.target.value.replace(/\D/g, '').slice(0, 11))} inputMode="numeric" className={inputClass} /></Field>
            <label className="block p-4 border-2 border-dashed border-[#147A84] rounded-2xl text-center text-[#147A84] cursor-pointer"><input type="file" accept="image/jpeg,image/png,application/pdf" onChange={selectId} className="hidden" />{idDocument ? <FileText className="w-5 h-5 mx-auto" /> : <Upload className="w-5 h-5 mx-auto" />}<span className="block text-xs font-bold mt-1">{idDocument?.name || 'Choose ID document'}</span></label>
            <label className="block p-4 border-2 border-dashed border-[#147A84] rounded-2xl text-center text-[#147A84] cursor-pointer"><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={selectWorkPhotos} className="hidden" /><Upload className="w-5 h-5 mx-auto" /><span className="block text-xs font-bold mt-1">{workPhotos.length ? `${workPhotos.length} work photos selected` : 'Choose 3 to 5 work photos'}</span></label>
            <BankAccountFields
              idPrefix="artisan-bank"
              banks={banks}
              value={{ accountNumber, bankCode, accountName, confirmed: bankConfirmed }}
              onChange={(next) => {
                setAccountNumber(next.accountNumber);
                setBankCode(next.bankCode);
                setAccountName(next.accountName);
                setBankConfirmed(next.confirmed);
              }}
              inputClassName={inputClass}
              labels={{
                accountNumber: t('dashboard.withdrawBankAccountNumber'),
                accountName: t('dashboard.withdrawAccountName'),
                bank: t('dashboard.withdrawBankLabel'),
                searchBank: t('dashboard.withdrawSearchBank'),
                chooseBank: t('dashboard.withdrawSelectBank'),
                namePlaceholder: t('dashboard.withdrawNamePlaceholder'),
                nameHint: t('dashboard.withdrawNameHint'),
                checkingName: t('dashboard.withdrawCheckingName'),
                confirmName: t('dashboard.withdrawConfirmName'),
                nameError: t('dashboard.withdrawNameError'),
                retry: t('dashboard.withdrawRetry'),
              }}
            />
            <label className="flex gap-3 text-xs text-slate-600"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5" /><span>I accept the Terms and Privacy Policy and consent to identity and payout-account verification.</span></label>
            <Turnstile action="artisan_signup" />
            <div className="flex gap-2"><button type="button" onClick={() => setStep(3)} className="w-1/3 py-3.5 bg-slate-100 rounded-2xl font-bold">Back</button><button type="submit" disabled={loading} className="w-2/3 py-3.5 bg-[#147A84] text-white rounded-2xl font-bold disabled:opacity-50">{loading ? 'Submitting…' : 'Submit for review'}</button></div>
          </form>}
        </section>
      </main>
    </div>
  );
}
