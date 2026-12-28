import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useApp } from '../context/AppContext';
import { ApiService, formatKobo } from '../services';
import { ShieldCheck } from 'lucide-react';

const CATEGORIES = [
  ['damage', 'Damage'],
  ['incomplete', 'Incomplete work'],
  ['theft', 'Theft'],
  ['other', 'Other'],
];

const STATUS_LABELS = {
  open: 'Open, awaiting review',
  under_review: 'Under review',
  approved: 'Approved, payout pending',
  partially_approved: 'Partially approved, payout pending',
  rejected: 'Rejected',
  paid: 'Paid',
  withdrawn: 'Withdrawn',
};

function ClaimCard({ claim, isClient, onChanged, showToast }) {
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const canRespond = ['open', 'under_review'].includes(claim.status);

  const respond = async () => {
    setBusy(true);
    try {
      const paths = [];
      for (const file of files.slice(0, 5)) {
        paths.push(await ApiService.uploadGuaranteeEvidence(claim.job_id, file));
      }
      await ApiService.respondGuaranteeClaim(claim.id, { message, evidence_paths: paths });
      showToast('Response recorded.', 'success');
      setMessage('');
      setFiles([]);
      await onChanged();
    } catch (err) {
      showToast(err.message || 'Response could not be recorded.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    try {
      await ApiService.withdrawGuaranteeClaim(claim.id);
      showToast('Claim withdrawn.', 'success');
      await onChanged();
    } catch (err) {
      showToast(err.message || 'Claim could not be withdrawn.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-bold text-sm text-[#0E3B40] capitalize">{claim.category.replace('_', ' ')} claim</p>
          <p className="text-[11px] text-slate-500 break-all">Job {claim.job_id} · {claim.id}</p>
        </div>
        <span className="px-2 py-0.5 text-[11px] font-extrabold rounded-full bg-[#E8F5F6] text-[#0E5C63] shrink-0">
          {STATUS_LABELS[claim.status] || claim.status}
        </span>
      </div>
      <p className="text-sm text-slate-600">{claim.description}</p>
      <dl className="text-xs space-y-1 text-slate-600">
        <div className="flex justify-between"><dt>Claimed</dt><dd className="font-bold">{formatKobo(claim.claimed_amount_kobo)}</dd></div>
        <div className="flex justify-between"><dt>Job cap</dt><dd>{formatKobo(claim.cap_kobo)}</dd></div>
        {claim.decision && (
          <div className="flex justify-between">
            <dt>Decision</dt>
            <dd className="font-bold">
              {claim.decision.outcome === 'reject'
                ? 'Rejected'
                : `${formatKobo(claim.decision.approvedAmountKobo)} approved`}
            </dd>
          </div>
        )}
        {claim.decision?.reason && <p className="text-slate-500">Reason: {claim.decision.reason}</p>}
        {claim.payout && (
          <p className="text-emerald-700 font-semibold">
            Paid {formatKobo(claim.payout.amountKobo)} via{' '}
            {claim.payout.method === 'wallet_credit' ? 'Artiva wallet credit' : `manual transfer (ref ${claim.payout.reference})`}
            {claim.payout.date ? ` on ${String(claim.payout.date).slice(0, 10)}` : ''}.
          </p>
        )}
      </dl>

      {claim.evidence?.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          {claim.evidence.map((item) => (
            <a key={item.index} href={item.url} target="_blank" rel="noreferrer" className="text-xs font-bold text-[#147A84] underline">
              Evidence {item.index + 1}
            </a>
          ))}
        </div>
      )}

      {(claim.responses || []).map((r, i) => (
        <div key={`${r.at}-${i}`} className="bg-[#F4F8F8] rounded-xl p-3 text-xs text-slate-600">
          <strong className="capitalize text-[#0E3B40]">{r.role}</strong>
          <span className="text-slate-500"> · {String(r.at).slice(0, 10)}</span>
          <p className="mt-1">{r.message}</p>
          {r.evidence_count > 0 && <p className="text-slate-500">{r.evidence_count} evidence photo(s) attached</p>}
        </div>
      ))}

      {(claim.timeline || []).length > 0 && (
        <ol className="text-[11px] text-slate-500 space-y-1 border-t border-slate-100 pt-2">
          {claim.timeline.map((entry, i) => (
            <li key={`${entry.at}-${i}`}>
              {String(entry.at).slice(0, 10)}, {entry.action.replaceAll('_', ' ')}
              {entry.reason ? `: ${entry.reason}` : ''}
            </li>
          ))}
        </ol>
      )}

      {canRespond && (
        <div className="space-y-2 border-t border-slate-100 pt-3">
          <label className="block text-xs font-bold text-slate-600">
            {isClient ? 'Add information' : 'Your response'}
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
              placeholder="Explain your side. Evidence photos are private to you, the other party and Artiva admin."
            />
          </label>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            onChange={(e) => setFiles([...e.target.files].slice(0, 5))}
            className="text-xs"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={respond}
              disabled={busy || message.trim().length < 2}
              className="flex-1 py-2.5 bg-[#147A84] text-white text-xs font-bold rounded-xl disabled:opacity-50"
            >
              {busy ? 'Sending…' : 'Send response'}
            </button>
            {isClient && (
              <button
                type="button"
                onClick={withdraw}
                disabled={busy}
                className="px-4 py-2.5 border border-red-200 text-red-700 text-xs font-bold rounded-xl disabled:opacity-50"
              >
                Withdraw
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Client claim form + status, artisan respond. Eligibility is always the
 * server's answer, the form only opens for a job the server says is
 * eligible (levy paid, completed/settled, inside the window).
 */
export function GuaranteeClaimsScreen({ initialJobId = null }) {
  const { currentUser, navigateTo, showToast, t } = useApp();
  const isClient = currentUser?.role !== 'artisan';
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [jobId, setJobId] = useState(initialJobId || '');
  const [eligibility, setEligibility] = useState(null);
  const [category, setCategory] = useState('damage');
  const [amountNaira, setAmountNaira] = useState('');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setClaims(await ApiService.getMyGuaranteeClaims());
    } catch (err) {
      setError(err.message || 'Claims could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const checkEligibility = useCallback(async (id) => {
    const clean = String(id || '').trim();
    if (!clean) return;
    setBusy(true);
    setError('');
    try {
      setEligibility(await ApiService.getGuaranteeEligibility(clean));
    } catch (err) {
      setEligibility(null);
      setError(err.message || 'Eligibility could not be checked.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (initialJobId && isClient) checkEligibility(initialJobId);
  }, [initialJobId, isClient, checkEligibility]);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      if (files.length === 0) throw new Error('Add at least one evidence photo.');
      const paths = [];
      for (const file of files.slice(0, 5)) {
        paths.push(await ApiService.uploadGuaranteeEvidence(jobId.trim(), file));
      }
      const { claim } = await ApiService.createGuaranteeClaim({
        job_id: jobId.trim(),
        category,
        description,
        claimed_amount_kobo: Math.round(Number(amountNaira) * 100),
        evidence_paths: paths,
      });
      showToast('Guarantee claim opened.', 'success');
      setEligibility(null);
      setDescription('');
      setAmountNaira('');
      setFiles([]);
      if (claim) setClaims((prev) => [claim, ...prev]);
      await load();
    } catch (err) {
      setError(err.message || 'Claim could not be opened.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title={t('guarantee.myClaims')} backTo={isClient ? 'client_dash' : 'artisan_dash'} />
      <main className="max-w-md md:max-w-3xl lg:max-w-5xl mx-auto px-4 py-4 space-y-4 animate-fade-in">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex gap-3">
          <ShieldCheck className="w-5 h-5 text-[#147A84] shrink-0" />
          <p className="text-xs text-slate-600 leading-relaxed">
            {t('guarantee.claimsIntro')}{' '}
            <button type="button" onClick={() => navigateTo('guarantee')} className="font-bold text-[#147A84] underline">
              {t('guarantee.title')}
            </button>
          </p>
        </div>

        {isClient && (
          <section className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <h2 className="font-bold text-sm text-[#0E3B40]">{t('guarantee.newClaim')}</h2>
            <label className="block text-xs font-bold text-slate-600">
              Job ID (from your receipt)
              <input
                value={jobId}
                onChange={(e) => { setJobId(e.target.value); setEligibility(null); }}
                className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                placeholder="job id"
              />
            </label>
            <button
              type="button"
              onClick={() => checkEligibility(jobId)}
              disabled={busy || !jobId.trim()}
              className="w-full py-2.5 bg-[#E8F5F6] text-[#0E5C63] text-xs font-extrabold rounded-xl disabled:opacity-50"
            >
              Check eligibility
            </button>
            {eligibility && !eligibility.eligible && (
              <div role="alert" className="bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl p-3 space-y-1">
                {eligibility.reasons.map((reason) => <p key={reason}>{reason}</p>)}
              </div>
            )}
            {eligibility?.eligible && (
              <div className="space-y-3">
                <p className="text-xs text-emerald-700 font-semibold">
                  Eligible: levy {formatKobo(eligibility.levy_kobo)} paid, cap{' '}
                  {formatKobo(eligibility.cap_kobo)}, claim by{' '}
                  {String(eligibility.claim_deadline).slice(0, 10)}. Maximum claim{' '}
                  {formatKobo(eligibility.max_claim_kobo)}.
                </p>
                <label className="block text-xs font-bold text-slate-600">
                  Category
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                  >
                    {CATEGORIES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-bold text-slate-600">
                  Amount claimed (₦)
                  <input
                    type="number"
                    min="0"
                    inputMode="decimal"
                    value={amountNaira}
                    onChange={(e) => setAmountNaira(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                  />
                </label>
                <label className="block text-xs font-bold text-slate-600">
                  What happened?
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={4}
                    className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal"
                    placeholder="Describe the loss and how it is connected to this job."
                  />
                </label>
                <label className="block text-xs font-bold text-slate-600">
                  Evidence photos (required, private)
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={(e) => setFiles([...e.target.files].slice(0, 5))}
                    className="mt-1 block text-xs font-normal"
                  />
                </label>
                <button
                  type="button"
                  onClick={submit}
                  disabled={busy || description.trim().length < 10 || !(Number(amountNaira) > 0) || files.length === 0}
                  className="w-full py-3 bg-[#147A84] text-white text-sm font-extrabold rounded-xl disabled:opacity-50"
                >
                  {busy ? 'Opening…' : t('guarantee.submitClaim')}
                </button>
              </div>
            )}
          </section>
        )}

        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        {loading ? <SkeletonLoader type="list" /> : claims.length === 0 ? (
          <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
            {t('guarantee.noClaims')}
          </div>
        ) : (
          claims.map((claim) => (
            <ClaimCard
              key={claim.id}
              claim={claim}
              isClient={claim.client_id === currentUser?.uid}
              onChanged={load}
              showToast={showToast}
            />
          ))
        )}
      </main>
    </div>
  );
}
