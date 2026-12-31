import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { BankSelect } from './BankSelect';
import { ApiService } from '../services';

/**
 * Nigerian withdrawal bank fields, owner order (2026-12-29):
 * 1 Account number, 2 Account name, 3 Bank (by name, never bank code).
 * Account name auto-fills from Paystack resolve once account number and
 * bank are chosen; the user confirms it matches before saving. A failed
 * resolve shows an error and never marks a typed name as verified.
 * value: { accountNumber, bankCode, accountName, confirmed }
 */
export function BankAccountFields({
  idPrefix = 'bank',
  banks = [],
  value,
  onChange,
  labels,
  onSendOtp = null,
  inputClassName = 'input-field',
  labelClassName = 'field-label',
}) {
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState('');
  const [retryCount, setRetryCount] = useState(0);
  const attemptedRef = useRef('');
  const { accountNumber = '', bankCode = '', accountName = '', confirmed = false, otpCode = '' } = value || {};

  useEffect(() => {
    if (!/^\d{10}$/.test(accountNumber) || !bankCode || accountName) return undefined;
    const key = `${accountNumber}:${bankCode}`;
    if (attemptedRef.current === key) return undefined;
    attemptedRef.current = key;
    let cancelled = false;
    setResolving(true);
    setResolveError('');
    ApiService.resolveBankAccount(accountNumber, bankCode)
      .then((account) => {
        if (cancelled) return;
        if (!account?.account_name) throw new Error(labels.nameError);
        onChange({ accountNumber, bankCode, accountName: account.account_name, confirmed: false, otpCode });
      })
      .catch((err) => {
        if (!cancelled) setResolveError(err?.message || labels.nameError);
      })
      .finally(() => { if (!cancelled) setResolving(false); });
    return () => { cancelled = true; };
    // onChange identity changes per render in parents; key fields drive this.
  }, [accountNumber, bankCode, accountName, retryCount]);

  const retry = () => {
    attemptedRef.current = '';
    setResolveError('');
    setRetryCount((n) => n + 1);
  };

  return (
    <div className="space-y-3">
      <div>
        <label className={labelClassName} htmlFor={`${idPrefix}-account-number`}>{labels.accountNumber}</label>
        <input
          id={`${idPrefix}-account-number`}
          inputMode="numeric"
          maxLength={10}
          value={accountNumber}
          onChange={(e) => onChange({
            accountNumber: e.target.value.replace(/\D/g, '').slice(0, 10),
            bankCode, accountName: '', confirmed: false, otpCode,
          })}
          className={inputClassName}
        />
      </div>
      <div>
        <label className={labelClassName} htmlFor={`${idPrefix}-account-name`}>{labels.accountName}</label>
        <input
          id={`${idPrefix}-account-name`}
          value={accountName}
          readOnly
          placeholder={resolving ? labels.checkingName : labels.namePlaceholder}
          className={`${inputClassName} ${accountName ? 'bg-emerald-50 border-emerald-200 font-bold' : 'bg-slate-50'}`}
        />
        <p className="text-[11px] text-slate-500 mt-1">
          {resolving ? labels.checkingName : labels.nameHint}
        </p>
        {resolveError && (
          <div role="alert" className="mt-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-2">
            <p>{resolveError}</p>
            <button type="button" onClick={retry} className="font-extrabold underline">{labels.retry}</button>
          </div>
        )}
        {accountName && (
          <label className="flex gap-2 items-start mt-2 text-xs font-semibold text-[#0E3B40]">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => onChange({ accountNumber, bankCode, accountName, confirmed: e.target.checked, otpCode })}
              className="mt-0.5"
            />
            <span><CheckCircle2 className="inline w-4 h-4 mr-1 text-emerald-600" />{labels.confirmName}</span>
          </label>
        )}
      </div>
      <BankSelect
        id={`${idPrefix}-bank`}
        banks={banks}
        value={bankCode}
        onChange={(code) => onChange({ accountNumber, bankCode: code, accountName: '', confirmed: false, otpCode })}
        label={labels.bank}
        searchPlaceholder={labels.searchBank}
        chooseLabel={labels.chooseBank}
        inputClassName={inputClassName}
      />
      {onSendOtp && labels.otpCode && (
        <div>
          <label className={labelClassName} htmlFor={`${idPrefix}-otp-code`}>{labels.otpCode}</label>
          <div className="flex gap-2">
            <input
              id={`${idPrefix}-otp-code`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otpCode}
              onChange={(e) => onChange({
                accountNumber, bankCode, accountName, confirmed,
                otpCode: e.target.value.replace(/\D/g, '').slice(0, 6),
              })}
              className={inputClassName}
            />
            <button type="button" onClick={onSendOtp} className="btn-secondary whitespace-nowrap">
              {labels.otpSend}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">{labels.otpHint}</p>
        </div>
      )}
    </div>
  );
}

export function bankFieldsReady(value) {
  return /^\d{10}$/.test(value?.accountNumber || '')
    && Boolean(value?.bankCode)
    && Boolean(value?.accountName)
    && value?.confirmed === true;
}
