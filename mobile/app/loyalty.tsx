import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '../src/lib/theme';
import { s, Page, Btn, Chips, Empty, useApi, StatusChip } from '../src/components/ui';
import { Hero, Section, Gate, KV, objOf, RecordCard, fmtDay } from '../src/components/all-pages-artisan';
import { t } from '../src/lib/i18n';

// Loyalty points, rewards and promotions from GET
// /api/all-pages/loyalty. Points are derived by the server from real
// completed paid jobs and qualified referrals.
// Redemption is not open and points have no cash value, so rewards
// and promotions are shown honestly as not live until the server
// offers them. Nothing here invents points, rewards or offers.
export default function Loyalty() {
  const router = useRouter();
  const params = useLocalSearchParams<any>();
  const [tab, setTab] = useState(params.promotionId ? 'Promotions' : 'Points');
  const me = useApi('/api/all-pages/loyalty');
  const [openPromo, setOpenPromo] = useState<string>(params.promotionId ? String(params.promotionId) : '');

  const d = objOf(me.data, ['loyalty']);
  const history = Array.isArray(d.rewards_history) ? d.rewards_history : [];
  const rewards = Array.isArray(d.rewards_available) ? d.rewards_available : [];
  const promos = Array.isArray(d.promotions) ? d.promotions : [];
  const promo = promos.find((p: any) => String(p.id) === openPromo);
  const redemptionOpen = d.redemption_enabled === true;

  return <Page state={me}>
    <Stack.Screen options={{ title: t('Loyalty and rewards') }} />
    <Hero eyebrow="Loyalty" title="Loyalty points"
      sub="Points recognise completed paid jobs and qualified referrals. They have no cash value and cannot be withdrawn." />
    <Chips options={['Points', 'Rewards', 'Promotions']} value={tab} onChange={setTab} />

    <Gate state={me} notYetTitle="Loyalty is not live yet"
      notYetSub="The loyalty programme has not launched on the server yet, so there are no points to show. Referral credit and wallet credit still work as normal.">
      {tab === 'Points' ? <>
        <View style={[s.card, { borderTopWidth: 6, borderTopColor: C.gold, alignItems: 'center', gap: 4 }]}>
          <Text style={s.sub}>{t('Your points')}</Text>
          <Text style={{ fontSize: 44, fontFamily: 'Outfit-ExtraBold', fontWeight: '800', color: C.tealDark }}>
            {d.points != null ? Number(d.points).toLocaleString('en-NG') : t('Unavailable')}</Text>
          {d.tier_label || d.tier ? <StatusChip status={d.tier}
            label={`${t('Tier')}: ${d.tier_label || d.tier}`} /> : null}
          {d.next_tier ? <Text style={s.sub}>{t('Next tier')}: {String(d.next_tier.label || d.next_tier.key)}
            {d.next_tier.points_needed != null
              ? ` (${Number(d.next_tier.points_needed).toLocaleString('en-NG')} ${t('points to go')})` : ''}</Text> : null}
        </View>
        <KV rows={[
          ['Completed paid jobs counted', d.counts?.completed_jobs ?? null],
          ['Qualified referrals counted', d.counts?.qualified_referrals ?? null],
          ['Cash value', d.cash_value_kobo != null ? t('None. Points cannot be withdrawn.') : null],
        ]} />
        {d.rules?.description ? <Section title="How points are earned">
          <Text style={s.sub}>{String(d.rules.description)}</Text>
        </Section> : null}
        {Array.isArray(d.tiers) && d.tiers.length ? <Section title="Tiers">
          {d.tiers.map((tier: any) => <View key={tier.key}
            style={[s.card, s.row, { justifyContent: 'space-between',
              borderColor: tier.key === d.tier ? C.gold : C.line,
              backgroundColor: tier.key === d.tier ? C.goldSoft : C.card }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{String(tier.label)}</Text>
            <Text style={s.sub}>{Number(tier.min_points).toLocaleString('en-NG')}+ {t('points')}</Text>
          </View>)}
        </Section> : null}
        <Section title="Points history">
          {history.length ? history.map((h: any) =>
            <RecordCard key={h.id} item={{ ...h, created_at: h.earned_at }}
              titleKeys={['title', 'trade', 'type']}
              right={h.points != null ? <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.green }}>
                +{Number(h.points).toLocaleString('en-NG')}</Text> : undefined}
              onPress={h.job_id ? () => router.push({ pathname: '/job', params: { id: h.job_id } } as any) : undefined} />)
            : <Empty icon="star-outline" title="No points yet"
                sub="Completed paid jobs and qualified referrals will earn points here." />}
        </Section>
        {d.note ? <Text style={s.sub}>{String(d.note)}</Text> : null}
      </> : null}

      {tab === 'Rewards' ? <Section title="Rewards"
        sub={redemptionOpen
          ? 'Redeem only what the server lists here. A reward is yours after the server confirms.'
          : 'Redemption is not open yet. Points are being recorded, and any rewards programme will be announced before redemption opens. Nothing is promised today.'}>
        {rewards.length ? rewards.map((r: any) => <View key={r.id} style={[s.card, { gap: 6 }]}>
          <View style={[s.row, { justifyContent: 'space-between', gap: 10 }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink, flex: 1 }}>{String(r.title || r.name || t('Reward'))}</Text>
            {r.points_cost != null ? <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.amber }}>
              {Number(r.points_cost).toLocaleString('en-NG')} {t('points')}</Text> : null}
          </View>
          {r.description ? <Text style={s.sub}>{String(r.description)}</Text> : null}
          {r.terms ? <Text style={s.sub}>{t('Terms')}: {String(r.terms)}</Text> : null}
          {r.expires_at ? <Text style={s.sub}>{t('Redeem by')}: {fmtDay(r.expires_at)}</Text> : null}
          <Btn title={redemptionOpen ? 'Redeem reward' : 'Redemption not open yet'}
            disabled={!redemptionOpen} onPress={() => {}} />
        </View>) : <Empty icon="gift-outline" title="No rewards available yet"
          sub="When rewards open, they will be listed here with their points cost and terms." />}
      </Section> : null}

      {tab === 'Promotions' ? <>
        {promo ? <Section title="Promotion detail">
          <View style={[s.card, { borderTopWidth: 6, borderTopColor: C.gold, gap: 6 }]}>
            <Text style={s.h2}>{String(promo.title || promo.name || t('Promotion'))}</Text>
            {promo.description ? <Text style={s.sub}>{String(promo.description)}</Text> : null}
            {promo.code ? <Text selectable style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark, fontSize: 18 }}>
              {String(promo.code)}</Text> : null}
            {promo.status ? <StatusChip status={promo.status} /> : null}
          </View>
          <KV rows={[
            ['Starts', promo.starts_at ? fmtDay(promo.starts_at) : null],
            ['Ends', promo.ends_at || promo.expires_at ? fmtDay(promo.ends_at || promo.expires_at) : null],
            ['Terms', promo.terms || null],
          ]} />
          <Btn ghost title="Back to promotions" onPress={() => setOpenPromo('')} />
        </Section> : <Section title="Current promotions"
          sub="Loyalty promotions will appear here with their code, dates and terms. Promo codes at payment still work when you have one.">
          {promos.length ? promos.map((p: any) =>
            <RecordCard key={p.id} item={p} onPress={() => setOpenPromo(String(p.id))} />)
            : <Empty icon="pricetag-outline" title="No promotions running"
                sub="New offers will appear here. Nothing is promised before it is listed." />}
        </Section>}
      </> : null}
    </Gate>

    <Btn ghost title="Referrals" onPress={() => router.push('/referrals' as any)} />
    <Btn ghost title="Wallet credit" onPress={() => router.push('/wallet' as any)} />
  </Page>;
}
