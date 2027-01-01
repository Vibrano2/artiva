import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import Constants from 'expo-constants';
import { C } from '../src/lib/theme';
import { s, Page, Async, Btn, MenuRow, Chips } from '../src/components/ui';
import { useAllPages, unwrap, SectionTitle } from '../src/components/all-pages-customer';
import { t } from '../src/lib/i18n';

const SECTIONS = ['Terms', 'Privacy', 'About', 'Security', 'Delete account'];

// Plain summaries shown only when the server has no legal text live.
// They describe how Artiva works today and are labelled as summaries;
// the full legal text replaces them when /api/all-pages/legal is live.
const SUMMARIES: Record<string, string[]> = {
  Terms: [
    'Artiva connects clients with artisans in Nigeria. You post a job, artisans send sealed quotes, and you choose who to hire.',
    'Payment for a job is held safely and released after completion, or after a dispute decision. Clients pay the job budget plus a flat ₦500 platform fee and a 1% guarantee levy capped at ₦50,000. Artisans pay 10% commission on earnings, or 7% with Artiva Pro.',
    'Check an artisan profile for the Verified badge before you hire. Keep payment inside Artiva so your job stays protected.',
    'Keep communication and payment on Artiva so your payment protection applies.',
  ],
  Privacy: [
    'Your phone number is used for sign-in codes and job updates. Your name, city and area are shown to artisans you hire.',
    'Exact location is only shared when you turn on live sharing for an active job. City and area text is what matching uses.',
    'Artiva never sees or stores your card details. Checkout is handled by the payment provider.',
    'You can request account deletion from Settings. Deletion follows the schedule shown there.',
  ],
  About: [
    'Artiva is a marketplace for hiring artisans in Nigeria, starting from Life Camp, Abuja.',
    'Clients post jobs and receive sealed quotes. Artisans build a record from real completed jobs and real reviews.',
  ],
  Security: [
    'Sign-in in this app is by phone code only. Never share your code with anyone, including anyone claiming to be Artiva.',
    'Sessions sign out after a period of inactivity. Payment success is only shown after server confirmation.',
    'Report suspicious behaviour from the artisan profile or through Help and support.',
  ],
  'Delete account': [
    'You can request deletion of your account from Settings. The request shows the date deletion will take effect and can be cancelled before then.',
    'Open jobs and held payments must settle first, so money owed to you or an artisan is never lost in a deletion.',
    'Deleting the app alone does not delete your account.',
  ],
};

// Legal: terms, privacy, about, app version, security and account
// deletion information. Full text comes from /api/all-pages/legal when
// live; until then honest labelled summaries are shown, never dressed
// up as the full legal document.
export default function Legal() {
  const router = useRouter();
  const p = useLocalSearchParams<any>();
  const initial = SECTIONS.includes(String(p.section)) ? String(p.section) : 'Terms';
  const [section, setSection] = useState(initial);
  const st = useAllPages('/api/all-pages/legal', null);
  const root = unwrap(st.data);
  const version = String(root.version || Constants.expoConfig?.version || '');
  const updated = root.updated_at || root.updatedAt || '';
  const key = section === 'Delete account' ? 'delete_account' : section.toLowerCase();
  const serverText = root[key] || root[`${key}_text`] || '';
  const paragraphs: string[] = serverText
    ? String(serverText).split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)
    : SUMMARIES[section];

  return <Page state={st}>
    <Stack.Screen options={{ title: t('Legal and about') }} />
    <Text style={s.h1}>{t('Legal and about')}</Text>
    <View style={[s.card, s.row, { justifyContent: 'space-between' }]}>
      <View>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Artiva app')}</Text>
        <Text style={s.sub}>{t('Version')} {version || t('not shown')}</Text>
        {updated ? <Text style={s.sub}>
          {t('Legal text updated')} {new Date(updated).toLocaleDateString()}
        </Text> : null}
      </View>
      <View style={{ backgroundColor: C.gold, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 }}>
        <Text style={{ color: C.ink, fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '900' }}>NG</Text>
      </View>
    </View>
    <Chips options={SECTIONS} value={section} onChange={setSection} />
    <Async state={st}>
      <SectionTitle title={section} />
      {!serverText ? <View style={[s.card, { backgroundColor: C.goldSoft }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Summary, full text pending')}</Text>
        <Text style={{ color: C.ink, lineHeight: 20 }}>
          {t('The full legal text is not live on the server yet. This plain summary describes how Artiva works today and will be replaced by the full document.')}
        </Text>
      </View> : null}
      <View style={[s.card, { gap: 12 }]}>
        {paragraphs.map((para, i) =>
          <Text key={i} style={[s.sub, { color: C.ink, lineHeight: 22 }]}>{t(para)}</Text>)}
      </View>
      {section === 'Delete account' ? <View style={{ gap: 10 }}>
        <Btn title="Go to account deletion in Settings"
          onPress={() => router.push('/settings' as any)} />
        <Text style={s.sub}>
          {t('Deletion is requested there, shows its effective date, and can be cancelled before that date.')}
        </Text>
      </View> : null}
      {section === 'Security' ? <MenuRow icon="shield-checkmark-outline"
        title="Safety centre" sub="Emergency contacts and safety tools"
        onPress={() => router.push('/safety' as any)} /> : null}
      <MenuRow icon="help-circle-outline" title="Help and support"
        sub="Answers and a way to reach Artiva"
        onPress={() => router.push('/help' as any)} />
      <MenuRow icon="shield-outline" title="Artiva Guarantee"
        sub="What the guarantee levy covers"
        onPress={() => router.push('/guarantee' as any)} />
    </Async>
  </Page>;
}
