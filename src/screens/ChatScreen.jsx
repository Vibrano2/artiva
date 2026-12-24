import React, { useState, useEffect, useRef } from 'react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import { Send, CheckCircle2, MapPin, CheckSquare, Scale, ShieldCheck } from 'lucide-react';
import { DisputePanel } from '../components/DisputePanel';
import { JobSafetyPanel } from '../components/JobSafetyPanel';

// Only a status reported by the server may be shown as held/refunded/etc.
// Job workflow status (matched / in_progress / completed) is not payment
// status and must never be presented as escrow state.
function serverPaymentStatus(job) {
  const candidates = [
    job?.escrow_status,
    job?.payment_status,
    job?.refund_status,
    job?.payment?.escrow_status,
    job?.payment?.status,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim().toLowerCase();
    }
  }
  return null;
}

export function ChatScreen({ job, artisan }) {
  const { currentUser, navigateTo, showToast, t } = useApp();
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [showDispute, setShowDispute] = useState(false);
  const [showSafety, setShowSafety] = useState(false);
  const messagesEndRef = useRef(null);

  const jobId = job?.job_id;
  const isClient = currentUser?.role !== 'artisan';
  const paymentStatus = serverPaymentStatus(job);
  const paymentHeld = ['held', 'paid', 'success'].includes(paymentStatus);
  const heldAmount = Number(
    job?.payment_amount ?? job?.amount_paid ?? job?.total_amount ?? job?.payment?.amount ?? NaN
  );
  const artisanVerified = Boolean(artisan?.is_verified ?? artisan?.verified);

  useEffect(() => {
    if (!jobId) {
      setLoading(false);
      return undefined;
    }

    const unsubscribe = ApiService.subscribeToChat(
      jobId,
      (fetchedMessages) => {
        // Keep local messages the server has not confirmed yet (sending /
        // failed) instead of letting a poll silently erase them.
        setMessages((previous) => {
          const localOnly = previous.filter((message) => {
            if (!message.local_status) return false;
            if (fetchedMessages.some((fetched) => fetched.id === message.id)) return false;
            // A confirmed local copy is dropped once the server list
            // contains the same message, so it is never shown twice.
            if (message.local_status === 'sent') {
              return !fetchedMessages.some(
                (fetched) => fetched.sender_uid === message.sender_uid
                  && (fetched.content || fetched.text) === message.text
              );
            }
            return true;
          });
          return [...fetchedMessages, ...localOnly];
        });
        setLoadError(null);
        setLoading(false);
      },
      (error) => {
        setLoadError(error?.message || 'Messages could not be loaded.');
        setLoading(false);
      }
    );
    return unsubscribe;
  }, [jobId]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!newMessage.trim()) return;

    const messageText = newMessage.trim();
    setNewMessage('');

    // Optimistic UI update, clearly marked until the server confirms it.
    const tempId = `local-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        sender_uid: currentUser.uid,
        text: messageText,
        created_at: new Date().toISOString(),
        local_status: 'sending',
      }
    ]);

    try {
      if (!jobId) throw new Error('A job is required to send a message.');
      await ApiService.sendChatMessage(jobId, messageText);
      // Replace the optimistic copy with the server's list so the message
      // is only shown as delivered once the server actually has it.
      try {
        const fetchedMessages = await ApiService.getChatMessages(jobId);
        setMessages((previous) => {
          const localOnly = previous.filter(
            (message) => message.local_status === 'failed' && message.id !== tempId
          );
          return [...fetchedMessages, ...localOnly];
        });
        setLoadError(null);
      } catch {
        setMessages((prev) => prev.map(
          (message) => (message.id === tempId ? { ...message, local_status: 'sent' } : message)
        ));
      }
    } catch {
      setMessages((prev) => prev.map(
        (message) => (message.id === tempId ? { ...message, local_status: 'failed' } : message)
      ));
      showToast('Message sending failed. Check connection.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col">
      <div className="sticky top-0 z-10 bg-white border-b border-slate-200">
        <Header title={artisan ? `${artisan.first_name} ${artisan.last_name}` : 'Chat'} backTo={isClient ? "client_dash" : "artisan_dash"} />
        
        {artisan && (
          <div className="flex items-center justify-between px-4 pb-3 bg-white border-t border-slate-50 pt-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-[#16858F] bg-[#E8F5F6] px-2 py-0.5 rounded-md uppercase tracking-wider">
                {artisan.trade}
              </span>
              {artisanVerified && (
                <div className="flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3" />
                  <span className="font-bold uppercase tracking-wider">Verified</span>
                </div>
              )}
            </div>
            
            <div className="flex gap-2">
              <button 
                onClick={() => navigateTo('live_tracking')}
                className="flex items-center gap-1 bg-slate-100 text-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs hover:bg-slate-200 transition-colors"
              >
                <MapPin className="w-3.5 h-3.5" />
                Track
              </button>
              <button
                onClick={() => setShowSafety((v) => !v)}
                className="flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs hover:bg-emerald-100 transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Safety
              </button>
              <button
                onClick={() => setShowDispute((v) => !v)}
                className="flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs hover:bg-amber-100 transition-colors"
              >
                <Scale className="w-3.5 h-3.5" />
                Dispute
              </button>
              {isClient && (
                <button
                  onClick={() => navigateTo('complete_rating', { job })}
                  className="flex items-center gap-1 bg-[#16858F] text-white px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs hover:bg-[#0E5C63] transition-colors"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  {t('chat.markDone')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {job && !artisan && (
        <div className="px-4 pt-3 max-w-md mx-auto w-full flex gap-2">
          <button
            onClick={() => setShowSafety((v) => !v)}
            className="flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-200 px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs hover:bg-emerald-100 transition-colors"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Safety
          </button>
          <button
            onClick={() => setShowDispute((v) => !v)}
            className="flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs hover:bg-amber-100 transition-colors"
          >
            <Scale className="w-3.5 h-3.5" />
            Dispute
          </button>
        </div>
      )}

      {job?.mode === 'catalogue' && (
        <div className="px-4 pt-3 max-w-md mx-auto w-full">
          <p className="text-[11px] leading-relaxed bg-[#E8F5F6] border border-[#16858F]/30 text-[#0E3B40] rounded-2xl px-3.5 py-2.5">
            <strong>Fixed-price booking:</strong> {job.title}
            {job.budget ? <> at <strong>₦{Number(job.budget).toLocaleString('en-NG')}</strong></> : null}.
            The price covers the catalogue scope and is not renegotiated here — extra work or
            materials are agreed through a proforma before purchase.
          </p>
        </div>
      )}

      {showDispute && job && (
        <div className="px-4 pt-3 max-w-md mx-auto w-full">
          <DisputePanel job={job} />
        </div>
      )}

      {showSafety && job && (
        <div className="px-4 pt-3 max-w-md mx-auto w-full">
          <JobSafetyPanel job={job} />
        </div>
      )}

      <main className="flex-1 px-4 py-4 overflow-y-auto space-y-4">
        {paymentStatus && (
          <div className="text-center pb-4">
            <span className="inline-block bg-slate-100 text-slate-500 text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full">
              {paymentHeld
                ? `${Number.isFinite(heldAmount) ? `₦${heldAmount.toLocaleString()} ` : ''}Held in Escrow`
                : `Payment status: ${paymentStatus.replaceAll('_', ' ')}`}
            </span>
          </div>
        )}

        {loadError && (
          <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold text-center">
            Couldn&apos;t load messages: {loadError} Retrying automatically…
          </div>
        )}

        {loading && messages.length === 0 ? (
          <div className="flex justify-center py-10">
            <div className="w-8 h-8 border-4 border-[#16858F] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.sender_uid === currentUser?.uid;
            return (
              <div key={msg.id} className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[80%] rounded-2xl p-3 ${
                    msg.local_status === 'failed'
                      ? 'bg-red-50 border border-red-300 text-red-900 rounded-br-sm'
                      : isMe
                        ? 'bg-[#16858F] text-white rounded-br-sm'
                        : 'bg-white border border-slate-200 text-[#0E3B40] rounded-bl-sm shadow-xs'
                  }`}
                >
                  <p className="text-sm leading-relaxed">{msg.content || msg.text}</p>
                </div>
                <span className={`text-[10px] mt-1 px-1 ${msg.local_status === 'failed' ? 'text-red-600 font-bold' : 'text-slate-400'}`}>
                  {msg.local_status === 'failed'
                    ? 'Failed to send — not delivered'
                    : msg.local_status === 'sending'
                      ? 'Sending…'
                      : msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Now'}
                </span>
              </div>
            );
          })
        )}
        {messages.length === 0 && !loading && !loadError && (
          <div className="text-center text-slate-400 text-sm mt-10">
            {t('chat.noMessages')}
          </div>
        )}
        <div ref={messagesEndRef} />
      </main>

      <div className="bg-white border-t border-slate-200 p-3 pb-safe">
        <form onSubmit={handleSendMessage} className="flex items-center gap-2 max-w-md mx-auto">
          {/* PRD says "Chat must be text-only for MVP", disabling image upload. */}
          {/* <button type="button" className="p-3 text-slate-400 ..."><ImageIcon /></button> */}
          <input
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder={t('chat.typeMessage')}
            className="flex-1 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-sm text-[#0E3B40] focus:border-[#16858F] focus:ring-1 focus:ring-[#16858F] focus:outline-hidden"
          />
          <button
            type="submit"
            disabled={!newMessage.trim()}
            className="p-3.5 bg-[#16858F] text-white rounded-2xl disabled:opacity-50 disabled:bg-slate-300 transition-colors btn-press touch-target"
          >
            <Send className="w-5 h-5 ml-0.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
