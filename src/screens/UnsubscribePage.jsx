import React, { useState } from 'react';
import { MailX, CheckCircle2 } from 'lucide-react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';

/**
 * Marketing-email unsubscribe landing page (/unsubscribe?token=…).
 * The signed token comes from the email footer; confirming POSTs it to the
 * backend suppression endpoint. Transactional job/payment messages are
 * unaffected. No login required — the token is the credential.
 */
export function UnsubscribePage() {
  const { navigateTo } = useApp();
  const [state, setState] = useState('confirm'); // confirm | working | done | error
  const [message, setMessage] = useState('');
  const token = new URLSearchParams(window.location.search).get('token') || '';

  const confirm = async () => {
    if (!token) {
      setState('error');
      setMessage('This unsubscribe link is missing its token. Use the link from the email footer.');
      return;
    }
    setState('working');
    try {
      const res = await ApiService.unsubscribeMarketing(token);
      setMessage(res?.message || 'You have been unsubscribed from marketing email.');
      setState('done');
    } catch (err) {
      setMessage(err?.message || 'This unsubscribe link is invalid or has expired.');
      setState('error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] pb-12">
      <Header title="Unsubscribe" backTo="home" />
      <main className="max-w-md mx-auto px-4 py-10">
        <div className="bg-white p-6 rounded-3xl border border-slate-200 text-center space-y-4">
          {state === 'done' ? (
            <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
          ) : (
            <MailX className="w-12 h-12 text-[#147A84] mx-auto" />
          )}
          <h1 className="text-xl font-bold text-[#0E3B40]">
            {state === 'done' ? 'Unsubscribed' : 'Unsubscribe from marketing email'}
          </h1>
          <p className="text-sm text-slate-500 leading-relaxed">
            {state === 'done' || state === 'error'
              ? message
              : 'You will stop receiving Artiva marketing email. Messages about your own jobs, payments and support tickets will still arrive.'}
          </p>
          {state !== 'done' && (
            <button
              type="button"
              disabled={state === 'working'}
              onClick={confirm}
              className="w-full bg-[#147A84] text-white font-bold py-3.5 rounded-xl btn-press disabled:opacity-50"
            >
              {state === 'working' ? 'Unsubscribing…' : 'Confirm unsubscribe'}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="w-full bg-slate-100 font-bold py-3.5 rounded-xl btn-press"
          >
            Back to Artiva
          </button>
        </div>
      </main>
    </div>
  );
}
