import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Alert, Pressable } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import * as Location from 'expo-location';
import { C, TRADES } from '../src/lib/theme';
import { s, Page, Btn, Field, Chips, MenuRow, Empty } from '../src/components/ui';
import { SectionTitle, DetailRows } from '../src/components/all-pages-customer';
import { api } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { t } from '../src/lib/i18n';

const BIOMETRIC_FLAG = 'artiva_biometric_preference_v1';
const STEPS = ['Country', 'Security', 'Profile', 'Location', 'Preferences', 'Done'];

// Account setup. Artiva serves Nigeria only today and says so plainly.
// The biometric step records a device preference flag in SecureStore;
// it is not sign-in and never replaces phone OTP. Profile, location
// and preferences save through the existing live endpoints, and each
// save is only reported done when the server accepts it.
export default function AccountSetup() {
  const router = useRouter();
  const A = useAuth();
  const p = A.profile || {};
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [biometricPref, setBiometricPref] = useState<boolean | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [locationNote, setLocationNote] = useState('');
  const [preferredTrades, setPreferredTrades] = useState<string[]>([]);
  const [preferredTime, setPreferredTime] = useState('Flexible');
  const [saved, setSaved] = useState<string[]>([]);

  useEffect(() => {
    setFirstName(p.first_name || ''); setLastName(p.last_name || '');
    setCity(p.location?.city || ''); setArea(p.location?.area || '');
  }, [A.profile?.uid]);
  useEffect(() => {
    SecureStore.getItemAsync(BIOMETRIC_FLAG)
      .then((v) => setBiometricPref(v === 'on' ? true : v === 'off' ? false : null))
      .catch(() => setBiometricPref(null));
  }, []);
  useEffect(() => {
    if (!A.user) return;
    api('/api/clients/me/preferences').then((d) => {
      const pr = d?.data?.preferences || {};
      if (Array.isArray(pr.preferred_trades)) setPreferredTrades(pr.preferred_trades);
      const label = { flexible: 'Flexible', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }[pr.preferred_time as string];
      if (label) setPreferredTime(label);
    }).catch(() => {});
  }, [A.user?.uid]);

  const markSaved = (label: string) =>
    setSaved((prev) => (prev.includes(label) ? prev : [...prev, label]));

  const setBiometric = async (on: boolean) => {
    try {
      await SecureStore.setItemAsync(BIOMETRIC_FLAG, on ? 'on' : 'off');
      setBiometricPref(on); markSaved('Security preference');
    } catch {
      Alert.alert(t('Security'), t('This device could not save the preference. Nothing about your sign-in changed.'));
    }
  };

  const saveProfile = async () => {
    if (!firstName.trim()) {
      Alert.alert(t('Profile'), t('Add your first name so artisans know who they are meeting.'));
      return false;
    }
    setBusy(true);
    try {
      await api('/api/auth/me/profile', { method: 'PATCH',
        body: { first_name: firstName.trim(), last_name: lastName.trim() } });
      markSaved('Profile'); A.refresh?.(); setBusy(false); return true;
    } catch (e: any) {
      Alert.alert(t('Profile'), e?.status === 404
        ? t('Profile saving is not live on the server yet.')
        : (e.message || t('Could not save your profile.')));
      setBusy(false); return false;
    }
  };

  const requestLocation = async () => {
    setLocationNote('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setLocationNote(t('Location permission was not granted. You can type your city and area below instead. Nothing is shared.'));
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      const places = await Location.reverseGeocodeAsync(pos.coords).catch(() => []);
      const place: any = places[0] || {};
      if (place.city || place.region) setCity(place.city || place.region);
      if (place.district || place.subregion) setArea(place.district || place.subregion);
      setLocationNote(t('Location found on this device. Check the city and area below, then save. Your exact position is not sent.'));
    } catch {
      setLocationNote(t('Location could not be read. Type your city and area below instead.'));
    }
  };

  const saveLocation = async () => {
    if (!city.trim() && !area.trim()) {
      Alert.alert(t('Location'), t('Add your city or area, or skip this step for now.'));
      return false;
    }
    setBusy(true);
    try {
      await api('/api/auth/me/location', { method: 'PATCH',
        body: { location: { city: city.trim(), area: area.trim() } } });
      markSaved('Location'); A.refresh?.(); setBusy(false); return true;
    } catch (e: any) {
      Alert.alert(t('Location'), e?.status === 404
        ? t('Location saving is not live on the server yet.')
        : (e.message || t('Could not save your location.')));
      setBusy(false); return false;
    }
  };

  const savePreferences = async () => {
    setBusy(true);
    try {
      await api('/api/clients/me/preferences', { method: 'PATCH', body: {
        preferred_trades: preferredTrades,
        preferred_time: preferredTime.toLowerCase(),
      } });
      markSaved('Preferences'); setBusy(false); return true;
    } catch (e: any) {
      Alert.alert(t('Preferences'), e?.status === 404
        ? t('Preference saving is not live on the server yet.')
        : (e.message || t('Could not save your preferences.')));
      setBusy(false); return false;
    }
  };

  const completion = useMemo(() => {
    const checks = [
      ['Country: Nigeria', true],
      ['Security preference', biometricPref !== null],
      ['Profile name', saved.includes('Profile') || !!(p.first_name || firstName.trim())],
      ['Location', saved.includes('Location') || !!(p.location?.city || city.trim())],
      ['Preferences', saved.includes('Preferences') || preferredTrades.length > 0],
    ] as [string, boolean][];
    const done = checks.filter(([, ok]) => ok).length;
    return { checks, pct: Math.round((done / checks.length) * 100) };
  }, [biometricPref, saved, p.first_name, p.location?.city, firstName, city, preferredTrades]);

  const next = async () => {
    if (step === 2 && A.user && !(await saveProfile())) return;
    if (step === 3 && A.user && (city.trim() || area.trim()) && !(await saveLocation())) return;
    if (step === 4 && A.user && !(await savePreferences())) return;
    setStep(Math.min(STEPS.length - 1, step + 1));
  };

  return <Page>
    <Stack.Screen options={{ title: t('Account setup') }} />
    <Text style={s.h1}>{t('Set up your account')}</Text>
    <View style={{ gap: 6 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.sub}>{t('Step')} {step + 1} {t('of')} {STEPS.length}: {t(STEPS[step])}</Text>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{completion.pct}%</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: C.tealSoft, overflow: 'hidden' }}>
        <View style={{ height: 8, width: `${completion.pct}%`, backgroundColor: C.teal }} />
      </View>
    </View>

    {step === 0 ? <View style={{ gap: 12 }}>
      <SectionTitle title="Country and market"
        sub="Artiva currently serves Nigeria only. Prices are in naira and artisans are listed by Nigerian city and area." />
      <View style={[s.card, s.row, { borderColor: C.teal, borderWidth: 2, minHeight: 64 }]}>
        <Ionicons name="flag-outline" size={22} color={C.tealDark} />
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('Nigeria')}</Text>
          <Text style={s.sub}>{t('Live market. Starting from Life Camp, Abuja, serving Nigeria.')}</Text>
        </View>
        <Ionicons name="checkmark-circle" size={22} color={C.teal} />
      </View>
      <View style={[s.card, { opacity: 0.65 }]}>
        <Text style={{ fontFamily: 'PlusJakartaSans-Bold', fontWeight: '700', color: C.ink }}>{t('Other countries')}</Text>
        <Text style={s.sub}>{t('Not available yet. Artiva will say so here when a new market opens. No other country can be selected today.')}</Text>
      </View>
      {A.user
        ? <View style={[s.card, { backgroundColor: C.tealSoft, borderColor: C.teal }]}>
            <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.tealDark }}>{t('Account created')}</Text>
            <Text style={s.sub}>{t('You are signed in. Finish the steps below so artisans can serve you well.')}</Text>
          </View>
        : <View style={{ gap: 10 }}>
            <Empty icon="person-outline" title="No account yet"
              sub="Create your account with phone sign-in first, then finish setup here." />
            <Btn title="Sign in or create account" onPress={() => router.push('/auth' as any)} />
          </View>}
    </View> : null}

    {step === 1 ? <View style={{ gap: 12 }}>
      <SectionTitle title="Biometric unlock preference"
        sub="Tell this device whether you want fingerprint or face unlock offered when it becomes available." />
      <View style={s.card}>
        <Text style={{ fontFamily: 'PlusJakartaSans-ExtraBold', fontWeight: '800', color: C.ink }}>{t('What this does and does not do')}</Text>
        <Text style={s.sub}>{t('This saves a preference flag on this device only, in secure storage.')}</Text>
        <Text style={s.sub}>{t('It is not sign-in. Phone code sign-in stays the way into your account, and no fingerprint or face data is collected by Artiva.')}</Text>
        <Text style={s.sub}>{t('Until biometric unlock is live in the app, this preference changes nothing about how you sign in.')}</Text>
      </View>
      <Chips options={['Use biometrics when available', 'Not now']}
        value={biometricPref === true ? 'Use biometrics when available'
          : biometricPref === false ? 'Not now' : ''}
        onChange={(v: string) => setBiometric(v.startsWith('Use'))} />
      {biometricPref !== null ? <Text style={s.sub}>
        {biometricPref
          ? t('Preference saved on this device: offer biometrics when available.')
          : t('Preference saved on this device: do not offer biometrics.')}
      </Text> : null}
    </View> : null}

    {step === 2 ? <View style={{ gap: 12 }}>
      <SectionTitle title="Profile completion"
        sub="Your name is shown to artisans you hire. Nothing else is required here." />
      <Field label="First name" value={firstName} onChangeText={setFirstName}
        placeholder="Your first name" autoCapitalize="words" />
      <Field label="Last name (optional)" value={lastName} onChangeText={setLastName}
        placeholder="Your last name" autoCapitalize="words" />
      {!A.user ? <Text style={s.sub}>{t('Sign in first so your profile can be saved to your account.')}</Text> : null}
    </View> : null}

    {step === 3 ? <View style={{ gap: 12 }}>
      <SectionTitle title="Your location"
        sub="City and area help match nearby artisans. You choose what is saved." />
      <Btn ghost title="Use my location" onPress={requestLocation} />
      {locationNote ? <Text style={s.sub}>{locationNote}</Text> : null}
      <Text style={s.h2}>{t('Or enter it manually')}</Text>
      <Field label="City" value={city} onChangeText={setCity}
        placeholder="For example Abuja" autoCapitalize="words" />
      <Field label="Area" value={area} onChangeText={setArea}
        placeholder="For example Life Camp" autoCapitalize="words" />
      <Text style={s.sub}>{t('Only the city and area text is saved. Your exact position is never sent from this screen.')}</Text>
    </View> : null}

    {step === 4 ? <View style={{ gap: 12 }}>
      <SectionTitle title="Preferences"
        sub="Trades you hire often and the time that suits you. Used to order recommendations." />
      <Text style={s.label}>{t('Trades you use')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {TRADES.map((trade) => {
          const on = preferredTrades.includes(trade);
          return <Pressable key={trade} accessibilityRole="checkbox"
            accessibilityLabel={t(trade)} accessibilityState={{ checked: on }}
            onPress={() => setPreferredTrades(on
              ? preferredTrades.filter((x) => x !== trade)
              : [...preferredTrades, trade])}
            style={[s.chip, on && s.chipOn]}>
            <Text style={{ color: on ? '#fff' : C.tealDark, fontFamily: 'PlusJakartaSans-SemiBold', fontWeight: '600' }}>{t(trade)}</Text>
          </Pressable>;
        })}
      </View>
      <Text style={s.label}>{t('Preferred time')}</Text>
      <Chips options={['Flexible', 'Morning', 'Afternoon', 'Evening']}
        value={preferredTime} onChange={setPreferredTime} />
      <SectionTitle title="Hiring for a business?"
        sub="Register your organisation to hire as a company, with members and shared jobs." />
      <MenuRow icon="business-outline" title="Business registration"
        sub="Create or manage your organisation"
        onPress={() => router.push('/organizations' as any)} />
    </View> : null}

    {step === 5 ? <View style={{ gap: 12 }}>
      <View style={[s.card, { alignItems: 'center', paddingVertical: 28, gap: 8 }]}>
        <Ionicons name={completion.pct === 100 ? 'checkmark-circle' : 'time-outline'}
          size={56} color={completion.pct === 100 ? C.green : C.teal} />
        <Text style={s.h2}>
          {completion.pct === 100 ? t('Setup complete') : t('Setup saved so far')}
        </Text>
        <Text style={[s.sub, { textAlign: 'center' }]}>
          {completion.pct === 100
            ? t('Your account is ready. Explore categories or post your first job.')
            : t('You can finish the remaining steps any time from Settings. Nothing unfinished blocks hiring.')}
        </Text>
      </View>
      <DetailRows rows={completion.checks.map(([label, ok]) =>
        [label, ok ? t('Done') : t('Not yet')] as [string, string])} />
      <Btn title="Explore categories" onPress={() => router.push('/explore' as any)} />
      <Btn ghost title="Post a job" onPress={() => router.push('/(tabs)/post' as any)} />
      <MenuRow icon="business-outline" title="Business registration"
        sub="Hire as an organisation instead"
        onPress={() => router.push('/organizations' as any)} />
    </View> : null}

    <View style={[s.row, { gap: 10 }]}>
      {step > 0 ? <View style={{ flex: 1 }}>
        <Btn ghost title="Back" onPress={() => setStep(step - 1)} />
      </View> : null}
      {step < STEPS.length - 1 ? <View style={{ flex: 1 }}>
        <Btn title={busy ? 'Saving...' : step === 3 && !city.trim() && !area.trim() ? 'Skip for now' : 'Continue'}
          disabled={busy} onPress={next} />
      </View> : null}
    </View>
  </Page>;
}
