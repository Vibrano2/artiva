import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, Clock3, KeyRound, LogOut, RefreshCw, ShieldCheck,
} from 'lucide-react';
import { CodeForm, RecoveryCodeSaver } from './AdminMfaGate';
import { AdminMfaService } from '../services/adminMfaService';

function formatDateTime(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function Detail({ label, value }) {
  return (
    <div className="bg-[#F4F8F8] border border-slate-200 rounded-2xl p-4 min-w-0">
      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 font-extrabold text-[#0E3B40] break-words">{value}</p>
    </div>
  );
}

const secondaryClass = 'min-h-[44px] flex-1 bg-white border border-slate-200 text-[#0E3B40] font-bold py-2.5 rounded-xl text-sm disabled:opacity-40';

/**
 * Own-account security settings for every admin. This component only
 * calls the signed-in admin's own MFA endpoints. Resetting another
 * admin stays super-admin only on Admins and roles.
 */
export function AdminSecurityPanel({ onSignOutEverywhere }) {
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState(null); // regenerate|reenrol|reenrol-confirm|logout-all
  const [enrolment, setEnrolment] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [codes, setCodes] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    const next = await AdminMfaService.status();
    setStatus(next);
    return next;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      await refresh();
    } catch (err) {
      setLoadError(err.message || 'Your security status could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => { void load(); }, [load]);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (err) {
      setError(err.message || 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const closeCodes = async () => {
    setCodes([]);
    setMode(null);
    setMessage('Recovery codes saved. The old codes no longer work.');
    try { await refresh(); } catch { /* status refreshes on next load */ }
  };

  if (loading) {
    return (
      <section className="bg-white p-5 rounded-2xl border border-slate-200" role="status">
        <p className="text-sm text-slate-600">Loading your security settings…</p>
      </section>
    );
  }

  if (loadError) {
    return (
      <section className="bg-white p-5 rounded-2xl border border-red-200 space-y-3" role="alert">
        <h2 className="font-extrabold text-[#0E3B40]">Security status unavailable</h2>
        <p className="text-sm font-bold text-red-700">{loadError}</p>
        <button type="button" onClick={load} className="min-h-[44px] px-4 py-2.5 bg-[#147A84] text-white text-sm font-bold rounded-xl">
          Try again
        </button>
      </section>
    );
  }

  if (!status?.configured) {
    return (
      <section className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
        <h2 className="font-extrabold text-[#0E3B40] flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#147A84]" /> Two-factor authentication
        </h2>
        <p className="text-sm text-slate-600">
          Two-factor authentication is not configured on the server yet.
        </p>
      </section>
    );
  }

  const recoveryRemaining = Number(status.recovery_codes_remaining || 0);

  return (
    <div className="space-y-5">
      <section className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
        <div>
          <h2 className="font-extrabold text-[#0E3B40] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#147A84]" /> Two-factor authentication
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {status.enrolled
              ? 'On for your account. Only you can change your own authenticator and recovery codes here.'
              : 'Not set up yet. You will be asked to set it up before using the admin console.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Detail label="Status" value={status.enrolled ? 'On' : 'Not set up'} />
          <Detail label="Enrolled" value={status.enrolled ? formatDateTime(status.enrolled_at) : 'Not enrolled'} />
          <Detail
            label="Recovery codes left"
            value={status.enrolled ? String(recoveryRemaining) : 'None yet'}
          />
          <Detail
            label="This sign-in"
            value={status.session_valid ? 'Two-factor verified' : 'Verification required'}
          />
          <Detail
            label="Fresh confirmation"
            value={status.session_fresh
              ? `Fresh until ${formatDateTime(status.step_up_fresh_until)}`
              : 'A fresh code is needed for sensitive actions'}
          />
          <Detail label="Session expires" value={formatDateTime(status.session_expires_at)} />
        </div>

        {status.enrolled && recoveryRemaining <= 2 && codes.length === 0 && (
          <div className="flex gap-3 bg-amber-50 border border-amber-200 rounded-2xl p-4" role="alert">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-700" />
            <p className="text-sm text-amber-900">
              You have {recoveryRemaining} recovery code{recoveryRemaining === 1 ? '' : 's'} left.
              Create a new set now so you are not locked out if you lose your authenticator.
            </p>
          </div>
        )}

        {message && <p role="status" className="text-sm font-bold text-[#147A84]">{message}</p>}
        {error && mode === null && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}

        {codes.length > 0 ? (
          <div className="border-t border-slate-100 pt-4">
            <h3 className="font-extrabold text-[#0E3B40] mb-3">Save your new recovery codes</h3>
            <RecoveryCodeSaver
              codes={codes}
              onDone={closeCodes}
              doneLabel="I saved them, close"
            />
          </div>
        ) : status.enrolled && !mode && (
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => { setError(''); setMessage(''); setMode('regenerate'); }}
              className={secondaryClass}
            >
              <span className="inline-flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4" /> New recovery codes
              </span>
            </button>
            <button
              type="button"
              onClick={() => { setError(''); setMessage(''); setMode('reenrol'); }}
              className={secondaryClass}
            >
              <span className="inline-flex items-center justify-center gap-2">
                <KeyRound className="w-4 h-4" /> Set up a new authenticator
              </span>
            </button>
          </div>
        )}

        {mode === 'regenerate' && codes.length === 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <p className="text-sm text-slate-600">
              Enter your current authenticator code. Creating a new set
              immediately cancels every old recovery code.
            </p>
            <CodeForm
              label="Current two-factor code"
              totpOnly
              submitLabel="Create new recovery codes"
              busy={busy}
              error={error}
              onSubmit={(code) => run(async () => {
                const data = await AdminMfaService.regenerateRecoveryCodes(code);
                setCodes(data.recovery_codes || []);
                setMode(null);
                await refresh();
              })}
            />
            <button type="button" disabled={busy} onClick={() => setMode(null)} className={`${secondaryClass} w-full`}>
              Cancel
            </button>
          </div>
        )}

        {mode === 'reenrol' && codes.length === 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <p className="text-sm text-slate-600">
              Enter your current authenticator code before starting setup
              for a new authenticator.
            </p>
            <CodeForm
              label="Current two-factor code"
              totpOnly
              submitLabel="Continue to new setup"
              busy={busy}
              error={error}
              onSubmit={(code) => run(async () => {
                const data = await AdminMfaService.startEnrolment(code);
                setEnrolment(data);
                setMode('reenrol-confirm');
                try {
                  const QRCode = (await import('qrcode')).default;
                  setQrDataUrl(await QRCode.toDataURL(data.otpauth_url, { width: 220, margin: 1 }));
                } catch { setQrDataUrl(''); }
              })}
            />
            <button type="button" disabled={busy} onClick={() => setMode(null)} className={`${secondaryClass} w-full`}>
              Cancel
            </button>
          </div>
        )}

        {mode === 'reenrol-confirm' && enrolment && codes.length === 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <p className="text-sm text-slate-600">
              Scan with your new authenticator, then enter its code. Your
              old authenticator and old recovery codes stop working when
              you confirm.
            </p>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="Two-factor setup QR code"
                className="mx-auto w-[220px] h-[220px] max-w-full"
              />
            )}
            <p className="text-xs text-slate-600 break-all">
              Manual entry key:{' '}
              <span className="font-mono font-bold text-[#0E3B40]">
                {enrolment.secret.replace(/(.{4})/g, '$1 ').trim()}
              </span>
            </p>
            <CodeForm
              label="Code from your new authenticator"
              totpOnly
              submitLabel="Confirm new authenticator"
              busy={busy}
              error={error}
              onSubmit={(code) => run(async () => {
                const data = await AdminMfaService.confirmEnrolment(code);
                setCodes(data.recovery_codes || []);
                setEnrolment(null);
                setMode(null);
                await refresh();
              })}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => { setEnrolment(null); setMode(null); }}
              className={`${secondaryClass} w-full`}
            >
              Cancel
            </button>
          </div>
        )}
      </section>

      <section className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
        <h2 className="font-extrabold text-[#0E3B40] flex items-center gap-2">
          <Clock3 className="w-5 h-5 text-[#147A84]" /> Sessions
        </h2>
        <p className="text-sm text-slate-600">
          Sign out everywhere if you used a shared device or think someone
          else may have your sign-in. This also signs you out here, and
          you will need your password and two-factor code to sign in again.
        </p>
        {mode === 'logout-all' ? (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 space-y-3" role="alert">
            <p className="text-sm font-bold text-red-800">
              Sign out of every device now?
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => run(async () => { await onSignOutEverywhere(); })}
                className="min-h-[44px] flex-1 bg-red-700 text-white font-bold py-2.5 rounded-xl text-sm disabled:opacity-40"
              >
                {busy ? 'Signing out…' : 'Yes, sign out everywhere'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setMode(null)}
                className={secondaryClass}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy || codes.length > 0}
            onClick={() => { setError(''); setMessage(''); setMode('logout-all'); }}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white border border-red-200 text-red-700 font-bold px-4 py-2.5 rounded-xl text-sm disabled:opacity-40"
          >
            <LogOut className="w-4 h-4" /> Sign out everywhere
          </button>
        )}
      </section>
    </div>
  );
}
