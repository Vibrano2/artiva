import React, { useState } from 'react';
import { View, Text, Alert } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { C, asList } from '../src/lib/theme';
import { s, Page, Async, Empty, useApi, MenuRow, Btn, Field } from '../src/components/ui';
import { ReviewCard } from '../src/components/cards';
import { t } from '../src/lib/i18n';
import { useAuth } from '../src/lib/auth';
import { api, enc } from '../src/lib/api';
import { ratingSummary } from '../src/lib/artisan';
import { starsText } from '../src/lib/cards';

// Real reviews and reputation numbers only. Reply posts to the real
// respond-to-review endpoint; contact details are blocked server-side.
export default function ArtisanReviews() {
  const router = useRouter();
  const A = useAuth();
  const uid = A.user?.uid;
  const rev = useApi(uid ? `/api/artisans/${enc(uid)}/reviews` : null);
  const trust = useApi('/api/artisans/me/trust');
  const reviews = asList(rev.data?.data?.reviews || rev.data?.data || rev.data);
  const rating = ratingSummary(reviews);
  const trustData = trust.data?.data?.trust || trust.data?.data || {};
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const reply = async (r: any) => {
    const text = (drafts[r.id] || '').trim();
    if (!text) { Alert.alert(t('My reviews'), t('Write your response first.')); return; }
    setBusy(r.id);
    try {
      const res = await api(`/api/artisans/me/reviews/${enc(r.id)}/response`, { method: 'POST', body: { text } });
      Alert.alert(t('My reviews'), res?.message || t('Response posted.'));
      rev.reload();
    } catch (e: any) {
      Alert.alert(t('My reviews'), e?.status === 404
        ? t('Review replies are not live on the server yet.')
        : (e.message || t('Could not post response.')));
    }
    setBusy('');
  };

  return <Page state={rev}>
    <Stack.Screen options={{ title: t('My reviews') }} />
    <View style={{ backgroundColor: C.teal, borderRadius: 18, padding: 20, gap: 4, borderLeftWidth: 6, borderLeftColor: C.gold }}>
      <Text style={{ color: C.onDarkMuted }}>{t('Reputation')}</Text>
      <Text style={{ color: '#fff', fontSize: 28, fontFamily: 'Outfit-ExtraBold', fontWeight: '800' }}>
        {rev.loading ? '…' : rating.average != null ? `${starsText(rating.average)} ${rating.average}` : t('No reviews yet')}
      </Text>
      <Text style={{ color: C.onDarkMuted }}>
        {rating.count} {t('reviews')} · {t('Trust tier')}: {String(trustData.tier || '—')}
      </Text>
      <Text style={{ color: C.onDarkMuted }}>{t('Ratings come only from completed, paid jobs.')}</Text>
    </View>
    <Async state={rev}>
      {reviews.length
        ? reviews.map((r: any, i: number) => (
          <View key={r.id || i} style={{ gap: 6 }}>
            <ReviewCard item={r} onPress={r.id&&uid?()=>router.push({pathname:'/review',params:{artisanId:uid,id:r.id}}):undefined} />
            <Field label={r.artisan_response ? t('Edit your response (7 days from first reply)') : t('Respond to this review')}
              value={drafts[r.id] ?? r.artisan_response?.text ?? ''}
              onChangeText={(v: string) => setDrafts((d) => ({ ...d, [r.id]: v }))}
              multiline placeholder="Thank the client. No phone numbers, emails or links." />
            <Btn ghost title={r.artisan_response ? t('Save response') : t('Post response')}
              disabled={busy === r.id} onPress={() => reply(r)} />
          </View>))
        : <Empty icon="star-outline" title="No reviews yet" sub="Reviews from completed jobs will appear here." />}
    </Async>
    <View style={s.card}>
      <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t('Responding to reviews')}</Text>
      <Text style={s.sub}>{t('You can respond once to each review and edit for 7 days. If a review is unfair or wrong, open it and report it for the Artiva team to check.')}</Text>
    </View>
    <MenuRow icon="help-buoy-outline" title="Support" onPress={() => router.push('/support')} />
  </Page>;
}
