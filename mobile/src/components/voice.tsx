import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useAudioPlayer, useAudioPlayerStatus, useAudioRecorder, useAudioRecorderState,
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync,
} from 'expo-audio';
import { C } from '../lib/theme';
import { s } from './ui';
import { apiUploadProgress, enc, resolvePhotoUrl } from '../lib/api';
import { t } from '../lib/i18n';
import { formatVoiceDuration } from '../lib/rules';

// Voice notes (Batch 6): expo-audio record/play wired to the existing
// backend (POST /api/chat/job/:id/voice, signed playback URL, 5MB,
// 1-120s, m4a/mp4 container). Permission is asked only on mic tap.

export function VoiceNotePlayer({ message, mine }: { message: any; mine: boolean }) {
  const url = resolvePhotoUrl(message?.voice?.url);
  const player = useAudioPlayer(url ? { uri: url } : null);
  const status = useAudioPlayerStatus(player);
  const total = status.duration || Number(message?.voice?.duration_seconds) || 0;
  const toggle = async () => {
    if (!url) return;
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (status.playing) player.pause();
      else {
        if (total && status.currentTime >= total - 0.2) await player.seekTo(0);
        player.play();
      }
    } catch { /* signed link may have expired; pull to refresh reloads it */ }
  };
  return (
    <View style={[s.row, { gap: 8 }]}>
      <Pressable
        accessibilityLabel={status.playing ? t('Pause voice note') : t('Play voice note')}
        disabled={!url}
        onPress={toggle}
        style={{
          width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
          backgroundColor: mine ? C.gold : C.tealSoft, opacity: url ? 1 : 0.45,
        }}>
        <Ionicons name={status.playing ? 'pause' : 'play'} size={19} color={mine ? C.ink : C.tealDark} />
      </Pressable>
      <View style={{ gap: 2 }}>
        <Text style={{ color: mine ? '#fff' : C.ink, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }}>
          {t('Voice note')} · {formatVoiceDuration(total)}
        </Text>
        <Text style={{ color: mine ? C.tealSoft : C.muted, fontSize: 12 }}>
          {status.playing || status.currentTime > 0
            ? `${formatVoiceDuration(status.currentTime)} / ${formatVoiceDuration(total)}`
            : t('Tap to listen')}
        </Text>
      </View>
    </View>
  );
}

type Phase = 'idle' | 'recording' | 'uploading' | 'failed';

export function VoiceComposer({ jobId, lang, onSent, onPhaseChange }: {
  jobId: string; lang: string; onSent: () => void; onPhaseChange?: (active: boolean) => void;
}) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recState = useAudioRecorderState(recorder);
  const [phase, setPhaseState] = useState<Phase>('idle');
  const setPhase = (p: Phase) => { setPhaseState(p); onPhaseChange?.(p !== 'idle'); };
  const [pct, setPct] = useState(0);
  const [failed, setFailed] = useState<{ uri: string; seconds: number; error: string } | null>(null);
  const startedRef = useRef(0);

  const seconds = Math.floor((recState.durationMillis || 0) / 1000);

  const upload = async (uri: string, secs: number) => {
    setPhase('uploading'); setPct(0);
    try {
      await apiUploadProgress(
        `/api/chat/job/${enc(jobId)}/voice`,
        { uri, name: `voice-${Date.now()}.m4a`, type: 'audio/mp4' },
        { duration_seconds: String(Math.max(1, Math.min(120, secs))), language: lang },
        setPct,
      );
      setFailed(null); setPhase('idle'); onSent();
    } catch (e: any) {
      setFailed({ uri, seconds: secs, error: e?.message || t('Voice note could not be sent.') });
      setPhase('failed');
    }
  };

  const stopAndSend = async () => {
    const secs = Math.max(1, Math.round((Date.now() - startedRef.current) / 1000));
    try { await recorder.stop(); } catch { /* uri may still exist */ }
    const uri = recorder.uri;
    if (!uri) {
      setFailed(null); setPhase('idle');
      Alert.alert(t('Voice notes'), t('Recording failed. Please try again.'));
      return;
    }
    upload(uri, secs);
  };

  // Backend cap is 120s: auto-stop and send at the limit.
  useEffect(() => {
    if (phase === 'recording' && seconds >= 120) stopAndSend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, seconds]);

  const start = async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t('Microphone permission'),
        t('Artiva needs microphone permission only to record voice notes in this chat. You can allow it in your phone settings.'));
      return;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      startedRef.current = Date.now();
      recorder.record();
      setPhase('recording');
    } catch {
      Alert.alert(t('Voice notes'), t('Recording could not start on this device.'));
    }
  };

  const cancel = async () => {
    try { await recorder.stop(); } catch { /* discard */ }
    setFailed(null); setPhase('idle');
  };

  if (phase === 'idle') {
    return (
      <Pressable accessibilityLabel={t('Record voice note')} onPress={start}
        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="mic-outline" size={21} color={C.tealDark} />
      </Pressable>
    );
  }

  return (
    <View style={[s.row, {
      flex: 1, gap: 8, backgroundColor: C.tealSoft, borderRadius: 14,
      paddingHorizontal: 12, paddingVertical: 8,
    }]}>
      <Ionicons name={phase === 'failed' ? 'alert-circle-outline' : 'mic'} size={20}
        color={phase === 'failed' ? C.danger : C.tealDark} />
      <Text style={{ flex: 1, color: C.ink, fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700' }} numberOfLines={2}>
        {phase === 'recording' ? `${t('Recording')} ${formatVoiceDuration(seconds)} / 2:00`
          : phase === 'uploading' ? `${t('Sending voice note')} ${pct}%`
          : failed?.error}
      </Text>
      {phase === 'recording' ? (
        <>
          <Pressable accessibilityLabel={t('Cancel recording')} onPress={cancel}>
            <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Cancel')}</Text>
          </Pressable>
          <Pressable accessibilityLabel={t('Send voice note')} onPress={stopAndSend}
            style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="send" size={17} color={C.ink} />
          </Pressable>
        </>
      ) : null}
      {phase === 'failed' && failed ? (
        <>
          <Pressable accessibilityLabel={t('Discard voice note')} onPress={() => { setFailed(null); setPhase('idle'); }}>
            <Text style={{ color: C.danger, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Discard')}</Text>
          </Pressable>
          <Pressable accessibilityLabel={t('Retry voice note')} onPress={() => upload(failed.uri, failed.seconds)}>
            <Text style={{ color: C.tealDark, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800' }}>{t('Retry')}</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}
