import React, { useState, useEffect, useRef } from 'react';
import { Header } from '../components/Header';
import { useApp } from '../context/AppContext';
import { ApiService } from '../services';
import {
  Send, CheckCircle2, MapPin, CheckSquare, Scale, ShieldCheck,
  Mic, Paperclip, Trash2, Languages, X,
} from 'lucide-react';
import { DisputePanel } from '../components/DisputePanel';
import { JobSafetyPanel } from '../components/JobSafetyPanel';
import { VoiceNotePlayer } from '../components/VoiceNotePlayer';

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
  const { currentUser, navigateTo, showToast, t, language } = useApp();
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [showDispute, setShowDispute] = useState(false);
  const [showSafety, setShowSafety] = useState(false);
  // Voice notes + translation (docs/CHAT_VOICE_TRANSLATION.md)
  const [preference, setPreference] = useState(null);
  const [viewOriginal, setViewOriginal] = useState({});
  const [manualTranslated, setManualTranslated] = useState({});
  const [translatingId, setTranslatingId] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [sendingVoice, setSendingVoice] = useState(false);
  const messagesEndRef = useRef(null);
  const recorderRef = useRef(null);
  const recordChunksRef = useRef([]);
  const recordStreamRef = useRef(null);
  const recordTimerRef = useRef(null);
  const recordStartedRef = useRef(0);
  const recordCancelledRef = useRef(false);
  const audioFileRef = useRef(null);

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
    if (!jobId) return undefined;
    let active = true;
    ApiService.getChatPreferences(jobId)
      .then((pref) => { if (active) setPreference(pref); })
      .catch(() => { /* toggle stays disabled until preference loads */ });
    return () => { active = false; };
  }, [jobId]);

  // Stop mic tracks/timer if the screen unmounts mid-recording.
  useEffect(() => () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recordCancelledRef.current = true;
      try { recorderRef.current.stop(); } catch { /* already stopped */ }
    }
  }, []);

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
      await ApiService.sendChatMessage(jobId, messageText, language);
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

  const translationConfigured = preference?.translation?.configured === true;
  const targetLanguage = preference?.target_language || language;
  const targetSupported = translationConfigured
    && (preference.translation.supported_languages || []).includes(targetLanguage);

  const refreshMessages = async () => {
    const fetchedMessages = await ApiService.getChatMessages(jobId);
    setMessages((previous) => {
      const localOnly = previous.filter((message) => message.local_status === 'failed');
      return [...fetchedMessages, ...localOnly];
    });
  };

  const toggleAutoTranslate = async () => {
    if (!jobId || !targetSupported) return;
    const next = !(preference?.auto_translate_enabled);
    try {
      const pref = await ApiService.setChatPreferences(jobId, {
        auto_translate_enabled: next,
        target_language: language,
      });
      setPreference(pref);
      if (next) await refreshMessages().catch(() => {});
    } catch (err) {
      showToast(err?.message || t('chat.translationUnavailable'), 'error');
    }
  };

  const handleTranslate = async (msg) => {
    if (!jobId || translatingId) return;
    setTranslatingId(msg.id);
    try {
      const translation = await ApiService.translateChatMessage(jobId, msg.id, targetLanguage);
      setManualTranslated((prev) => ({ ...prev, [msg.id]: true }));
      setViewOriginal((prev) => ({ ...prev, [msg.id]: false }));
      setMessages((prev) => prev.map((message) => (message.id === msg.id
        ? {
          ...message,
          translations: {
            ...(message.translations || {}),
            [targetLanguage]: {
              text: translation.text, provider: translation.provider,
              source_language: translation.source_language,
              detected_source_language: translation.detected_source_language,
              translated_at: translation.translated_at,
            },
          },
        }
        : message)));
    } catch (err) {
      // Honest server errors (503 unconfigured, 429 limit) shown as-is.
      showToast(err?.message || t('chat.translationUnavailable'), 'error');
    } finally {
      setTranslatingId(null);
    }
  };

  const handleDeleteMessage = async (msg) => {
    if (!jobId) return;
    if (!window.confirm(t('chat.confirmDeleteMessage'))) return;
    try {
      await ApiService.deleteChatMessage(jobId, msg.id);
      setMessages((prev) => prev.map((message) => (message.id === msg.id
        ? {
          ...message, deleted: true, content: '', text: '', translations: {},
          voice: message.voice ? { ...message.voice, url: null } : message.voice,
        }
        : message)));
    } catch (err) {
      showToast(err?.message || t('common.errorGeneric'), 'error');
    }
  };

  const sendVoiceBlob = async (blob, durationSeconds) => {
    if (!jobId || sendingVoice) return;
    if (durationSeconds > 120) {
      showToast(t('chat.voiceTooLong'), 'error');
      return;
    }
    setSendingVoice(true);
    try {
      await ApiService.sendVoiceNote(
        jobId, blob, Math.max(0.1, Math.round(durationSeconds * 10) / 10), language,
      );
      await refreshMessages().catch(() => {});
    } catch (err) {
      showToast(err?.message || t('chat.voiceSendFailed'), 'error');
    } finally {
      setSendingVoice(false);
    }
  };

  const stopRecordingTracks = () => {
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    recordTimerRef.current = null;
    recordStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordStreamRef.current = null;
    setRecording(false);
    setRecordSeconds(0);
  };

  const startRecording = async () => {
    if (recording || sendingVoice) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast(t('chat.micUnsupported'), 'error');
      audioFileRef.current?.click();
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      showToast(t('chat.micDenied'), 'error');
      return;
    }
    const mimeType = [
      'audio/webm;codecs=opus', 'audio/webm',
      'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4',
    ].find((candidate) => MediaRecorder.isTypeSupported(candidate));
    let recorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      showToast(t('chat.micUnsupported'), 'error');
      audioFileRef.current?.click();
      return;
    }
    recordStreamRef.current = stream;
    recorderRef.current = recorder;
    recordChunksRef.current = [];
    recordCancelledRef.current = false;
    recorder.ondataavailable = (event) => {
      if (event.data?.size) recordChunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const durationSeconds = (Date.now() - recordStartedRef.current) / 1000;
      const cancelled = recordCancelledRef.current;
      const type = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0];
      const blob = new Blob(recordChunksRef.current, { type });
      stopRecordingTracks();
      if (!cancelled && blob.size > 0) void sendVoiceBlob(blob, durationSeconds);
    };
    recordStartedRef.current = Date.now();
    recorder.start();
    setRecording(true);
    setRecordSeconds(0);
    recordTimerRef.current = setInterval(() => {
      const elapsed = (Date.now() - recordStartedRef.current) / 1000;
      setRecordSeconds(Math.floor(elapsed));
      if (elapsed >= 120 && recorderRef.current?.state !== 'inactive') {
        showToast(t('chat.voiceTooLong'), 'info');
        recorderRef.current.stop(); // auto-send at the 2-minute cap
      }
    }, 250);
  };

  const finishRecording = (cancel) => {
    recordCancelledRef.current = cancel;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopRecordingTracks();
    }
  };

  const handleAudioFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const allowed = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/x-m4a'];
    let type = String(file.type || '').split(';')[0];
    if (!allowed.includes(type) && /\.m4a$/i.test(file.name)) type = 'audio/x-m4a';
    if (!allowed.includes(type)) {
      showToast(t('chat.micUnsupported'), 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast(t('chat.voiceSendFailed'), 'error');
      return;
    }
    // Duration must be measurable client-side; the server re-validates it.
    const durationSeconds = await new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(audio.duration); };
      audio.onerror = () => { URL.revokeObjectURL(url); resolve(NaN); };
      audio.src = url;
    });
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
      showToast(t('chat.voiceSendFailed'), 'error');
      return;
    }
    await sendVoiceBlob(new Blob([file], { type }), durationSeconds);
  };

  const formatRecordTime = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;


  return (
    <div className="min-h-screen bg-[#F4F8F8] flex flex-col">
      <div className="sticky top-0 z-10 bg-white border-b border-slate-200">
        <Header title={artisan ? `${artisan.first_name} ${artisan.last_name}` : 'Chat'} backTo={isClient ? "client_dash" : "artisan_dash"} />
        
        {artisan && (
          <div className="flex items-center justify-between px-4 pb-3 bg-white border-t border-slate-50 pt-2">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-[#147A84] bg-[#E8F5F6] px-2 py-0.5 rounded-md uppercase tracking-wider">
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
                  className="flex items-center gap-1 bg-[#147A84] text-white px-3 py-1.5 rounded-xl text-xs font-bold shadow-xs hover:bg-[#0E5C63] transition-colors"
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

      {job && (
        <div className="px-4 pt-3 max-w-md mx-auto w-full">
          <div className="flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5">
            <label htmlFor="chat-auto-translate" className="flex items-center gap-2 text-xs font-bold text-[#0E3B40]">
              <Languages className="w-4 h-4 text-[#147A84]" />
              {t('chat.autoTranslate')}
            </label>
            <button
              id="chat-auto-translate"
              type="button"
              role="switch"
              aria-checked={preference?.auto_translate_enabled === true}
              disabled={!targetSupported}
              onClick={toggleAutoTranslate}
              className={`relative w-11 h-6 rounded-full transition-colors disabled:opacity-40 ${
                preference?.auto_translate_enabled ? 'bg-[#147A84]' : 'bg-slate-300'
              }`}
            >
              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all ${
                preference?.auto_translate_enabled ? 'left-[22px]' : 'left-0.5'
              }`} />
            </button>
          </div>
          {preference && !targetSupported && (
            <p className="text-[11px] text-slate-500 mt-1.5 px-1">{t('chat.translationUnavailable')}</p>
          )}
        </div>
      )}

      {job?.mode === 'catalogue' && (
        <div className="px-4 pt-3 max-w-md mx-auto w-full">
          <p className="text-[11px] leading-relaxed bg-[#E8F5F6] border border-[#147A84]/30 text-[#0E3B40] rounded-2xl px-3.5 py-2.5">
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
          <JobSafetyPanel job={job} evidenceMessageIds={messages.filter((m) => !m.local_status).map((m) => m.id)} />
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
            <div className="w-8 h-8 border-4 border-[#147A84] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.sender_uid === currentUser?.uid;
            const isVoice = msg.type === 'voice';
            const translation = !isVoice && !msg.deleted
              ? msg.translations?.[targetLanguage] : null;
            const showTranslated = Boolean(translation) && !viewOriginal[msg.id]
              && (manualTranslated[msg.id]
                || (!isMe && preference?.auto_translate_enabled));
            const canTranslate = !isVoice && !msg.deleted && !msg.local_status
              && targetSupported && msg.language !== targetLanguage;
            return (
              <div key={msg.id} className={`chat-msg-in flex flex-col ${isMe ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[80%] rounded-2xl p-3 ${
                    msg.local_status === 'failed'
                      ? 'bg-red-50 border border-red-300 text-red-900 rounded-br-sm'
                      : msg.deleted
                        ? 'bg-slate-100 border border-slate-200 text-slate-500 italic rounded-br-sm'
                        : isMe
                          ? 'bg-[#147A84] text-white rounded-br-sm'
                          : 'bg-white border border-slate-200 text-[#0E3B40] rounded-bl-sm shadow-xs'
                  }`}
                >
                  {msg.deleted ? (
                    <p className="text-sm leading-relaxed">{t('chat.messageDeleted')}</p>
                  ) : isVoice ? (
                    <VoiceNotePlayer voice={msg.voice} isMe={isMe} />
                  ) : (
                    <>
                      <p className="text-sm leading-relaxed">
                        {showTranslated ? translation.text : (msg.content || msg.text)}
                      </p>
                      {showTranslated && (
                        <p className={`text-[10px] mt-1 font-semibold ${isMe ? 'text-white/70' : 'text-slate-400'}`}>
                          {t('chat.translatedLabel')}
                        </p>
                      )}
                    </>
                  )}
                </div>
                <span className={`text-[10px] mt-1 px-1 flex items-center gap-2 ${msg.local_status === 'failed' ? 'text-red-600 font-bold' : 'text-slate-400'}`}>
                  <span>
                    {msg.local_status === 'failed'
                      ? 'Failed to send — not delivered'
                      : msg.local_status === 'sending'
                        ? 'Sending…'
                        : msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Now'}
                  </span>
                  {canTranslate && !translation && (
                    <button
                      type="button"
                      disabled={translatingId === msg.id}
                      onClick={() => handleTranslate(msg)}
                      className="font-bold text-[#147A84] underline disabled:opacity-50"
                    >
                      {t('chat.translate')}
                    </button>
                  )}
                  {translation && (manualTranslated[msg.id]
                    || (!isMe && preference?.auto_translate_enabled)) && (
                    <button
                      type="button"
                      onClick={() => setViewOriginal((prev) => ({
                        ...prev, [msg.id]: !viewOriginal[msg.id],
                      }))}
                      className="font-bold text-[#147A84] underline"
                    >
                      {showTranslated ? t('chat.showOriginal') : t('chat.showTranslation')}
                    </button>
                  )}
                  {isMe && !msg.deleted && !msg.local_status && (
                    <button
                      type="button"
                      onClick={() => handleDeleteMessage(msg)}
                      aria-label={t('chat.deleteMessage')}
                      className="font-bold text-slate-400 hover:text-red-600 inline-flex items-center gap-0.5"
                    >
                      <Trash2 className="w-3 h-3" />
                      {t('chat.deleteMessage')}
                    </button>
                  )}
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
        <input
          ref={audioFileRef}
          type="file"
          accept="audio/webm,audio/ogg,audio/mp4,audio/x-m4a,.m4a"
          className="hidden"
          onChange={handleAudioFile}
          aria-label={t('chat.pickAudio')}
        />
        {recording ? (
          <div className="flex items-center gap-2 max-w-md mx-auto" role="status">
            <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse shrink-0" />
            <span className="flex-1 text-sm font-bold text-[#0E3B40]">
              {t('chat.recording')} {formatRecordTime(recordSeconds)} / 2:00
            </span>
            <button
              type="button"
              onClick={() => finishRecording(true)}
              aria-label={t('chat.cancelRecording')}
              className="p-3.5 bg-slate-100 text-slate-700 rounded-2xl btn-press touch-target"
            >
              <X className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => finishRecording(false)}
              aria-label={t('chat.sendVoice')}
              className="p-3.5 bg-[#147A84] text-white rounded-2xl btn-press touch-target"
            >
              <Send className="w-5 h-5 ml-0.5" />
            </button>
          </div>
        ) : (
          <form onSubmit={handleSendMessage} className="flex items-center gap-2 max-w-md mx-auto">
            <button
              type="button"
              onClick={() => audioFileRef.current?.click()}
              disabled={sendingVoice}
              aria-label={t('chat.pickAudio')}
              className="p-3.5 bg-slate-100 text-slate-600 rounded-2xl disabled:opacity-50 btn-press touch-target"
            >
              <Paperclip className="w-5 h-5" />
            </button>
            <input
              type="text"
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              placeholder={t('chat.typeMessage')}
              className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-sm text-[#0E3B40] focus:border-[#147A84] focus:ring-1 focus:ring-[#147A84] focus:outline-hidden"
            />
            {newMessage.trim() ? (
              <button
                type="submit"
                aria-label={t('chat.send')}
                className="p-3.5 bg-[#147A84] text-white rounded-2xl transition-colors btn-press touch-target"
              >
                <Send className="w-5 h-5 ml-0.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                disabled={sendingVoice}
                aria-label={t('chat.recordVoice')}
                className="p-3.5 bg-[#147A84] text-white rounded-2xl disabled:opacity-50 transition-colors btn-press touch-target"
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
