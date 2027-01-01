import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Linking, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { C } from '../lib/theme';
import { s, Btn } from './ui';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { gateState, AppGate } from '../lib/native';

// Force-update + maintenance gate (Batch 6). Reads the public
// GET /api/app/config (env-driven on the server). Fail-open: any fetch
// error or malformed config lets the app run, so a config mistake can
// never lock every installed build out. Mockup colours throughout.
export function AppGateScreen({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<AppGate | null>(null);
  const [checked, setChecked] = useState(false);
  const version = String(Constants.expoConfig?.version || '0.0.0');

  const check = useCallback(async () => {
    try {
      const r = await api('/api/app/config', { auth: false });
      setConfig(r?.data || null);
    } catch {
      setConfig(null); // fail-open
    }
    setChecked(true);
  }, []);
  useEffect(() => { check(); }, [check]);

  const state = checked ? gateState(config, version) : 'ok';
  if (state === 'ok') return <>{children}</>;

  const storeUrl = Platform.OS === 'ios' ? config?.ios_store_url : config?.android_store_url;
  return (
    <View style={{ flex: 1, backgroundColor: C.darker, padding: 24, justifyContent: 'center', gap: 14 }}>
      <View style={{
        width: 72, height: 72, borderRadius: 36, backgroundColor: C.teal,
        alignItems: 'center', justifyContent: 'center', alignSelf: 'center',
      }}>
        <Ionicons name={state === 'maintenance' ? 'construct-outline' : 'arrow-up-circle-outline'}
          size={38} color={C.gold} />
      </View>
      <Text style={{ color: C.onDark, fontSize: 24, fontFamily: 'Outfit-ExtraBold', fontWeight: '800', textAlign: 'center' }}>
        {state === 'maintenance' ? t('Artiva is briefly down') : t('Update Artiva to continue')}
      </Text>
      <Text style={{ color: C.onDarkMuted, fontSize: 15, lineHeight: 22, textAlign: 'center' }}>
        {state === 'maintenance'
          ? (config?.message || t('We are doing maintenance and will be back shortly. Your jobs and payments are safe.'))
          : t('This version of the app is no longer supported. Update to the latest version to keep booking artisans safely.')}
      </Text>
      <Text style={{ color: C.onDarkMuted, fontSize: 13, textAlign: 'center' }}>
        {t('Your version')}: {version}
        {config?.latest_version ? ` · ${t('Latest')}: ${config.latest_version}` : ''}
      </Text>
      {state === 'update' && storeUrl ? (
        <Btn title="Update now" onPress={() => Linking.openURL(storeUrl).catch(() => {})} />
      ) : null}
      <Btn ghost title="Check again" onPress={check} />
      <Text style={[s.sub, { textAlign: 'center' }]}>
        {t('In immediate danger on a job, call 112.')}
      </Text>
    </View>
  );
}
