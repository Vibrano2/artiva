import React from 'react';
import { View, Text } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '../src/lib/theme';
import { s, Page, Btn, Empty, useApi, StatusChip } from '../src/components/ui';
import { Hero, Section, Gate, KV, objOf, RecordCard } from '../src/components/all-pages-artisan';
import { t } from '../src/lib/i18n';

// Featured listing information and eligibility from GET
// /api/all-pages/featured. Placement is earned from real records
// (verification, availability, completed jobs, rating, complete
// profile), cannot be bought, and meeting the criteria does not
// guarantee a position. Only verified artisans qualify.
export default function Featured() {
  const router = useRouter();
  const st = useApi('/api/all-pages/featured');
  const d = objOf(st.data, []);
  const elig = d.eligibility || null;
  const criteria = Array.isArray(elig?.criteria) ? elig.criteria : [];
  const featured = Array.isArray(d.featured) ? d.featured : [];

  return <Page state={st}>
    <Stack.Screen options={{ title: t('Featured listing') }} />
    <Hero eyebrow="Featured listing" title="Featured listing"
      sub="Featured placement is earned from your real Artiva record. It cannot be bought, and it never changes your rating, reviews or verification." />

    <Gate state={st} notYetTitle="Featured listings are not live yet"
      notYetSub="Featured placement has not launched on the server yet. No payment is being taken for it. Artiva Pro ranking boost and your normal profile still work.">
      {d.how_it_works ? <View style={[s.card, { backgroundColor: C.tealSoft, borderColor: C.teal }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{t('How it works')}</Text>
        <Text style={s.sub}>{String(d.how_it_works)}</Text>
        {d.purchasable === false
          ? <Text style={s.sub}>{t('Featured placement is not for sale. Anyone offering to sell it is not Artiva.')}</Text> : null}
      </View> : null}

      <Section title="Your eligibility"
        sub="Checked by the server from your real profile and job record.">
        {elig ? <>
          <View style={[s.card, { borderTopWidth: 6, borderTopColor: C.gold, gap: 10 }]}>
            <View style={[s.row, { gap: 8 }]}>
              <Ionicons name={elig.eligible ? 'checkmark-circle' : 'information-circle'} size={24}
                color={elig.eligible ? C.green : C.amber} />
              <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>
                {elig.currently_featured ? t('You are featured now')
                  : elig.eligible ? t('You meet the featured criteria')
                  : t('Not eligible yet')}</Text>
              <StatusChip status={elig.currently_featured ? 'active' : elig.eligible ? 'eligible' : 'pending'}
                label={elig.currently_featured ? t('Featured') : elig.eligible ? t('Eligible') : t('In progress')} />
            </View>
            {elig.is_demo ? <Text style={s.sub}>
              {t('Only verified artisans can be featured.')}</Text> : null}
            {criteria.map((c: any) => <View key={c.key} style={[s.row, { gap: 8, alignItems: 'flex-start' }]}>
              <Ionicons name={c.met ? 'checkmark-circle' : 'ellipse-outline'} size={19}
                color={c.met ? C.green : C.muted} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{String(c.label)}</Text>
                {c.current != null && c.required != null
                  ? <Text style={s.sub}>{t('You have')} {c.current} {t('of')} {c.required}</Text> : null}
              </View>
            </View>)}
          </View>
          <KV rows={[
            ['Minimum completed jobs', d.thresholds?.min_completed_jobs ?? null],
            ['Minimum rating', d.thresholds?.min_rating ?? null],
          ]} />
        </> : <Empty icon="person-outline" title="Sign in as an artisan"
          sub="Eligibility is checked against your artisan profile." />}
      </Section>

      <Section title="Currently featured artisans"
        sub="Artisans meeting every criterion right now, from real records.">
        {featured.length ? featured.map((a: any) =>
          <RecordCard key={a.id} item={a} titleKeys={['name', 'displayName', 'trade']}
            subKeys={['trade', 'area', 'city']}
            onPress={a.id ? () => router.push({ pathname: '/artisan', params: { id: a.id } } as any) : undefined} />)
          : <Empty icon="star-outline" title="No featured artisans yet"
              sub="Artisans who meet every criterion will appear here." />}
      </Section>
    </Gate>

    <Btn ghost title="Improve my profile" onPress={() => router.push('/artisan-edit' as any)} />
    <Btn ghost title="Verification" onPress={() => router.push('/artisan-verification' as any)} />
    <Btn ghost title="My services" onPress={() => router.push('/my-services' as any)} />
    <Btn ghost title="Artiva Pro" onPress={() => router.push('/subscriptions' as any)} />
  </Page>;
}
