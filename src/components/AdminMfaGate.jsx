import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Download, KeyRound, ShieldCheck } from 'lucide-react';
import { AdminMfaService } from '../services/adminMfaService';

const inputClass = 'w-full border border-slate-200 rounded-xl px-3 py-3 text-center text-lg font-bold tracking-[0.3em] text-[#0E3B40]';
const primaryClass = 'min-h-[44px] w-full bg-[#147A84] text-white font-bold py-3 rounded-xl disabled:opacity-40';

function Shell({ title, children }) {
  return (
    <div className="min-h-screen bg-[#F4F8F8] flex items-center justify-center px-4 py-10">
      <div className="bg-white p-6 rounded-3xl border border-slate-200 max-w-sm w-full space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-[#147A84]" />
          <h1 className="font-extrabold text-[#0E3B40]">{title}</h1>
        </div>
        {children}
      </div>
    </div>
  );
}

export function RecoveryCodeSaver({ codes, onDone, doneLabel = 'I saved them, continue' }) {
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState('');
  const text = [
    'Artiva admin recovery codes',
    'Each code works once. Keep this file somewhere safe and private.',
    '',
    ...codes,
    '',
  ].join('\n');

  const copyCodes = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Recovery codes copied.');
    } catch {
      setNotice('Copy was blocked by this browser. Download the file or write the codes down.');
    }
  };

  const downloadCodes = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'artiva-admin-recovery-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice('Recovery codes file downloaded.');
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        Each code works once if you lose your authenticator. They are shown
        only now, so copy or download them and keep them somewhere safe.
      </p>
      <ul className="bg-[#F4F8F8] border border-slate-200 rounded-2xl p-4 grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
        {codes.map((code) => (
          <li key={code} className="font-mono text-xs font-bold text-[#0E3B40] break-all">{code}</li>
        ))}
      </ul>
      <div className="flex flex-col sm:flex-row gap-2">
        <button type="button" onClick={copyCodes} className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 bg-white border border-slate-200 text-[#0E3B40] font-bold py-2.5 rounded-xl text-sm">
          <Copy className="w-4 h-4" /> Copy codes
        </button>
        <button type="button" onClick={downloadCodes} className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 bg-white border border-slate-200 text-[#0E3B40] font-bold py-2.5 rounded-xl text-sm">
          <Download className="w-4 h-4" /> Download codes
        </button>
      </div>
      {notice && <p role="status" className="text-sm font-bold text-[#147A84]">{notice}</p>}
      <label className="flex items-start gap-3 bg-[#E8F5F6] border border-[#147A84]/25 rounded-2xl p-4 text-sm font-bold text-[#0E3B40]">
        <input
          type="checkbox"
          checked={saved}
          onChange={(event) => setSaved(event.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-[#147A84]"
        />
        <span>I have saved these recovery codes somewhere safe.</span>
      </label>
      <button type="button" disabled={!saved} onClick={onDone} className={primaryClass}>
        <span className="inline-flex items-center justify-center gap-2">
          {saved && <Check className="w-4 h-4" />} {doneLabel}
        </span>
      </button>
    </div>
  );
}

function RecoveryCodes({ codes, onDone }) {
  return (
    <Shell title="Save your recovery codes">
      <RecoveryCodeSaver codes={codes} onDone={onDone} />
    </Shell>
  );
}

export function CodeForm({ label, submitLabel, onSubmit, busy, error, totpOnly = false }) {
  const inputId = useId();
  const helpId = `${inputId}-help`;
  const [code, setCode] = useState('');
  const clean = code.trim();
  const valid = totpOnly ? /^\d{6}$/.test(clean) : clean.length >= 6;
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => { event.preventDefault(); if (valid) onSubmit(clean); }}
    >
      <label className="block text-sm font-bold text-[#0E3B40]" htmlFor={inputId}>
        {label}
      </label>
      <input
        id={inputId}
        value={code}
        onChange={(event) => setCode(totpOnly
          ? event.target.value.replace(/\D/g, '').slice(0, 6)
          : event.target.value)}
        inputMode={totpOnly ? 'numeric' : 'text'}
        autoComplete="one-time-code"
        maxLength={totpOnly ? 6 : undefined}
        placeholder={totpOnly ? '6-digit code' : 'Code'}
        aria-describedby={helpId}
        className={inputClass}
      />
      <p id={helpId} className="text-xs text-slate-600">
        {totpOnly
          ? 'Type the current 6 numbers from your authenticator app. The button turns on when all 6 are entered.'
          : 'Enter the 6-digit authenticator code, or a recovery code.'}
      </p>
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      <button type="submit" disabled={busy || !valid} className={primaryClass}>
        {busy ? 'Checking…' : submitLabel}
      </button>
    </form>
  );
}

/**
 * Blocks admin screens until MFA enrolment / this-login verification is
 * done (server enforces the same gate on every admin API route).
 * Inactive when the server has no MFA pepper configured.
 */
export function AdminMfaGate({ active, children }) {
  const [phase, setPhase] = useState('loading'); // loading|clear|enrol|confirm|recovery|verify|error
  const [enrolment, setEnrolment] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [stepUp, setStepUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const checkedFor = useRef(null);
  const autoStartedFor = useRef(false);

  const check = useCallback(async () => {
    try {
      const status = await AdminMfaService.status();
      if (!status?.configured || status.session_valid) setPhase('clear');
      else if (!status.enrolled) setPhase('enrol');
      else setPhase('verify');
    } catch {
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    if (checkedFor.current) return;
    checkedFor.current = true;
    void check();
  }, [active, check]);

  useEffect(() => {
    if (!active) return undefined;
    const onRequired = (event) => {
      const code = event.detail?.code;
      if (code === 'MFA_STEP_UP_REQUIRED') setStepUp(true);
      else if (code === 'MFA_ENROLMENT_REQUIRED') setPhase('enrol');
      else if (code === 'MFA_REQUIRED') setPhase('verify');
    };
    window.addEventListener('artiva:admin-mfa-required', onRequired);
    return () => window.removeEventListener('artiva:admin-mfa-required', onRequired);
  }, [active]);

  const beginEnrolment = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const data = await AdminMfaService.startEnrolment();
      if (!data?.secret || !data?.otpauth_url) {
        throw new Error('Setup could not be prepared. Tap Start setup to try again.');
      }
      setEnrolment(data);
      setQrDataUrl('');
      setPhase('confirm');
      try {
        const QRCode = (await import('qrcode')).default;
        setQrDataUrl(await QRCode.toDataURL(data.otpauth_url, { width: 220, margin: 1 }));
      } catch { setQrDataUrl(''); }
      return true;
    } catch (err) {
      setEnrolment(null);
      setPhase('enrol');
      setError(err.message || 'Setup could not be prepared. Tap Start setup to try again.');
      return false;
    } finally { setBusy(false); }
  }, []);

  // Auto-start: never show a code field before the server has saved a
  // pending secret and the QR/manual key is on screen.
  useEffect(() => {
    if (!active || phase !== 'enrol' || autoStartedFor.current) return;
    autoStartedFor.current = true;
    void beginEnrolment();
  }, [active, phase, beginEnrolment]);

  if (!active) return children;
  if (phase === 'loading') {
    return (
      <Shell title="Admin security">
        <p className="text-sm text-slate-600" role="status">Checking two-factor authentication…</p>
      </Shell>
    );
  }
  if (phase === 'error') {
    return (
      <Shell title="Admin security">
        <p className="text-sm text-slate-600">Your admin security status could not be checked.</p>
        <button type="button" onClick={() => { setPhase('loading'); void check(); }} className={primaryClass}>
          Try again
        </button>
      </Shell>
    );
  }
  if (phase === 'recovery') {
    return <RecoveryCodes codes={recoveryCodes} onDone={() => setPhase('clear')} />;
  }

  const run = async (fn) => {
    setBusy(true); setError('');
    try { await fn(); } catch (err) {
      setError(err.message || 'That did not work. Please try again.');
    } finally { setBusy(false); }
  };

  if (phase === 'enrol') {
    return (
      <Shell title="Set up two-factor authentication">
        <p className="text-sm text-slate-600">
          Step 1 of 2: tap Start setup. You will get a QR code and a
          manual key to add to your authenticator app. There is no code
          to enter yet.
        </p>
        {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
        <button
          type="button"
          disabled={busy}
          className={primaryClass}
          onClick={() => { autoStartedFor.current = true; void beginEnrolment(); }}
        >
          {busy ? 'Preparing your QR code…' : 'Start setup'}
        </button>
      </Shell>
    );
  }

  if (phase === 'confirm' && enrolment) {
    return (
      <Shell title="Scan with your authenticator">
        <p className="text-sm text-slate-600">
          Step 1: scan this QR code with Google Authenticator, Microsoft
          Authenticator or a similar app. On this phone, tap the link or
          add the manual key in the app instead. Step 2: enter the
          6-digit code the app shows.
        </p>
        {qrDataUrl
          ? <img src={qrDataUrl} alt="Two-factor setup QR code" className="mx-auto w-[220px] h-[220px]" />
          : (
            <a href={enrolment.otpauth_url} className="block text-center text-sm font-bold text-[#147A84] underline">
              Open in your authenticator app
            </a>
          )}
        <p className="text-xs text-slate-600 break-all">
          Manual entry key:{' '}
          <span className="font-mono font-bold text-[#0E3B40]">
            {enrolment.secret.replace(/(.{4})/g, '$1 ').trim()}
          </span>
        </p>
        {notice && <p role="status" className="text-sm font-bold text-[#147A84]">{notice}</p>}
        <CodeForm
          key={enrolment.secret}
          label="Step 2: code from your authenticator"
          submitLabel="Turn on two-factor authentication"
          busy={busy}
          error={error}
          totpOnly
          onSubmit={(code) => {
            setBusy(true); setError(''); setNotice('');
            AdminMfaService.confirmEnrolment(code)
              .then((data) => {
                setRecoveryCodes(data.recovery_codes || []);
                setEnrolment(null);
                setPhase('recovery');
              })
              .catch(async (err) => {
                if (err.code === 'MFA_ENROLMENT_NOT_STARTED'
                  || err.code === 'MFA_ENROLMENT_EXPIRED') {
                  const restarted = await beginEnrolment();
                  if (restarted) {
                    setNotice('That setup was not saved or had expired, so a new QR code is ready above. Scan it again, then enter the new code.');
                  }
                } else {
                  setError(err.message || 'That code did not work. Check the app and try again.');
                }
              })
              .finally(() => setBusy(false));
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => { setNotice(''); void beginEnrolment().then((ok) => {
            if (ok) setNotice('New QR code ready above. Scan it, then enter the new code. Old codes from the previous QR will not work.');
          }); }}
          className="min-h-[44px] w-full bg-white border border-slate-200 text-[#0E3B40] font-bold py-2.5 rounded-xl disabled:opacity-40"
        >
          Get a new QR code
        </button>
      </Shell>
    );
  }

  if (phase === 'verify') {
    return (
      <Shell title="Enter your two-factor code">
        <p className="text-sm text-slate-600">
          Enter the 6-digit code from your authenticator app. A recovery
          code also works, once.
        </p>
        <CodeForm
          label="Two-factor code"
          submitLabel="Continue to admin console"
          busy={busy}
          error={error}
          onSubmit={(code) => run(async () => {
            await AdminMfaService.verify(code);
            setPhase('clear');
          })}
        />
      </Shell>
    );
  }

  return (
    <>
      {children}
      {stepUp && (
        <div className="fixed inset-0 z-[70] bg-[#06151F]/70 flex items-center justify-center px-4">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 max-w-sm w-full space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-6 h-6 text-[#147A84]" />
              <h2 className="font-extrabold text-[#0E3B40]">Confirm it is you</h2>
            </div>
            <p className="text-sm text-slate-600">
              This action needs a fresh two-factor code. Enter it, then try
              the action again.
            </p>
            <CodeForm
              label="Two-factor code"
              submitLabel="Confirm"
              busy={busy}
              error={error}
              onSubmit={(code) => run(async () => {
                await AdminMfaService.verify(code);
                setStepUp(false);
              })}
            />
            <button
              type="button"
              onClick={() => setStepUp(false)}
              className="min-h-[44px] w-full bg-white border border-slate-200 text-[#0E3B40] font-bold py-2.5 rounded-xl"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
