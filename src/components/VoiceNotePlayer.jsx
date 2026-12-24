import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { API_BASE_URL } from '../services/apiConfig';
import { useApp } from '../context/AppContext';

function formatSeconds(value) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const total = Math.round(value);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Voice-note bubble player. The signed audio URL is captured on first
 * render and only refreshed after a load error: chat polls every few
 * seconds and each poll carries a freshly signed URL, which must not
 * restart playback mid-note.
 */
export function VoiceNotePlayer({ voice, isMe }) {
  const { t } = useApp();
  const audioRef = useRef(null);
  const [src, setSrc] = useState(() => (voice?.url ? `${API_BASE_URL}${voice.url}` : null));
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(
    Number.isFinite(voice?.duration_seconds) ? voice.duration_seconds : 0,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src && voice?.url) setSrc(`${API_BASE_URL}${voice.url}`);
  }, [src, voice?.url]);

  if (!voice?.url && !src) {
    return <p className="text-sm italic opacity-80">{t('chat.voiceNote')}</p>;
  }

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      return;
    }
    try {
      await audio.play();
    } catch {
      setFailed(true);
    }
  };

  const seek = (event) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrent(audio.currentTime);
  };

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

  return (
    <div className="flex items-center gap-2.5 min-w-[180px]">
      <audio
        ref={audioRef}
        src={src || undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setCurrent(0); }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setDuration(e.currentTarget.duration);
          }
        }}
        onError={() => {
          // Signed link may have expired; adopt the latest URL once.
          if (voice?.url && src !== `${API_BASE_URL}${voice.url}`) {
            setSrc(`${API_BASE_URL}${voice.url}`);
          } else {
            setFailed(true);
            setPlaying(false);
          }
        }}
      />
      <button
        type="button"
        onClick={toggle}
        disabled={failed}
        aria-label={playing ? t('chat.pauseVoice') : t('chat.playVoice')}
        className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-50 ${
          isMe ? 'bg-white/20 text-white' : 'bg-[#E8F5F6] text-[#16858F]'
        }`}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1">
        <button
          type="button"
          onClick={seek}
          aria-label={t('chat.voiceNote')}
          className={`block w-full h-1.5 rounded-full overflow-hidden ${isMe ? 'bg-white/30' : 'bg-slate-200'}`}
        >
          <span
            className={`block h-full rounded-full ${isMe ? 'bg-white' : 'bg-[#16858F]'}`}
            style={{ width: `${progress}%` }}
          />
        </button>
        <p className={`text-[10px] mt-1 font-semibold ${isMe ? 'text-white/80' : 'text-slate-500'}`}>
          {failed
            ? t('chat.voiceLoadFailed')
            : `${t('chat.voiceNote')} · ${formatSeconds(playing || current > 0 ? current : duration)} / ${formatSeconds(duration)}`}
        </p>
      </div>
    </div>
  );
}
