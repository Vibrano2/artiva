import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { C } from '../src/lib/theme';
import { s, Page, Async, Btn, useApi, StatusChip, DemoBadge, MenuRow } from '../src/components/ui';
import { t } from '../src/lib/i18n';
import { apiUpload, enc } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { verificationState } from '../src/lib/artisan';
import { QualificationsSection } from '../src/components/batch8';
import { OnboardingSection } from '../src/components/batch10';

const COPY: Record<string, { title: string; body: string; icon: string }> = {
  approved: { title: 'You are verified', body: 'Your profile is approved. Clients can match and book you.', icon: 'shield-checkmark-outline' },
  pending: { title: 'Verification pending', body: 'Artiva is checking your details and ID. You cannot receive jobs until your profile is approved.', icon: 'hourglass-outline' },
  rejected: { title: 'Verification not approved', body: 'Your profile was not approved. Re-upload a clear ID photo, then contact support if you need help.', icon: 'close-circle-outline' },
  additional_info: { title: 'More information needed', body: 'Artiva needs more information to finish your verification. Re-upload your ID or contact support.', icon: 'alert-circle-outline' },
  demo: { title: 'Demo listing', body: 'This is a demo listing for testing. It is not a verified artisan.', icon: 'flask-outline' },
  unknown: { title: 'Status unavailable', body: 'We could not read your verification status. Pull to retry.', icon: 'help-circle-outline' },
};

// Verification status + ID-uploaded flag from the real profile (the
// document itself is never returned). No selfie provider; none faked.
export default function ArtisanVerification() {
  const router = useRouter();
  const A = useAuth();
  const uid = A.user?.uid;
  const me = useApi(uid ? `/api/artisans/${enc(uid)}` : null);
  const [busy, setBusy] = useState(false);
  const profile = me.data?.data?.profile || me.data?.data || {};
  const state = verificationState(profile);
  const copy = COPY[state];

  const reupload = async () => {
    if (!uid) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert(t('Verification status'), t('Photo permission is needed to upload your ID.')); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setBusy(true);
    try {
      await apiUpload(`/api/artisans/${enc(uid)}/id-document`, {
        uri: a.uri, name: a.fileName || `id-${Date.now()}.jpg`, type: a.mimeType || 'image/jpeg',
      });
      Alert.alert(t('Verification status'), t('ID uploaded. Artiva will review it.'));
      me.reload();
    } catch (e: any) { Alert.alert(t('Verification status'), e.message || t('Could not upload ID.')); }
    setBusy(false);
  };

  return <Page state={me}>
    <Stack.Screen options={{ title: t('Verification status') }} />
    <Async state={me}>
      <View style={[s.card, { alignItems: 'center', gap: 8, paddingVertical: 28, borderTopWidth: 6, borderTopColor: C.gold }]}>
        <Ionicons name={copy.icon as any} size={48} color={C.teal} />
        <Text style={s.h2}>{t(copy.title)}</Text>
        <StatusChip status={state} />
        <DemoBadge item={profile} />
        <Text style={[s.sub, { textAlign: 'center' }]}>{t(copy.body)}</Text>
      </View>
      <View style={s.card}>
        <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t('ID document')}</Text>
        <Text style={s.sub}>{profile.id_uploaded === true
          ? t('Your ID is on file with Artiva. It stays private and is never shown to clients.')
          : profile.id_uploaded === false
            ? t('No ID is on file yet. Upload a clear ID photo so Artiva can verify you.')
            : t('The app cannot confirm from the server whether your ID is already on file. If you are unsure, upload it again. Your ID stays private and is never shown to clients.')}</Text>
        {profile.trade_change_request
          ? <Text style={s.sub}>{t('Trade change to')} {profile.trade_change_request.requested_trade} {t('is waiting for Artiva approval.')}</Text> : null}
      </View>
      {state !== 'approved' && state !== 'demo'
        ? <Btn title="Upload ID document" disabled={busy} onPress={reupload} /> : null}
      <OnboardingSection />
      {state !== 'demo' ? <QualificationsSection /> : null}
      <MenuRow icon="create-outline" title="Edit artisan profile" onPress={() => router.push('/artisan-edit')} />
      <MenuRow icon="help-buoy-outline" title="Support" sub="Ask about your verification" onPress={() => router.push('/support')} />
    </Async>
  </Page>;
}
