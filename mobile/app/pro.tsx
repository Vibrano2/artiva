import React from 'react';
import {Text,Alert} from 'react-native';
import {Linking} from 'react-native';
import {DetailScreen} from '../src/components/list';
import {Btn,s,FeeNote,MenuRow,SectionHead} from '../src/components/ui';
import {useRouter} from 'expo-router';
import {t} from '../src/lib/i18n';
import {api} from '../src/lib/api';
export default function Pro(){const router=useRouter();
  return <DetailScreen title="Artiva Pro" path="/api/pro/state">
    <Text style={s.sub}>{t('Artiva Pro is ₦4,900 per 30 days. It lowers your commission from 10% to 7%, with ranking boost and profile analytics.')}</Text>
    <FeeNote/>
    <Btn title="Subscribe with Paystack" onPress={async()=>{try{const d=await api('/api/pro/checkout',{method:'POST',body:{}});const u=d.authorizationUrl||d.url;if(u)await Linking.openURL(u);else Alert.alert(t('Not available yet'),t('Checkout did not return a payment link.'));}catch(e:any){Alert.alert(t('Not available yet'),e.message);}}}/>
  <SectionHead title="Profile analytics"/>
    <Text style={s.sub}>{t('Views, quotes and bookings from your real activity are on your performance screen.')}</Text>
    <MenuRow icon="speedometer-outline" title="Performance" onPress={()=>router.push('/artisan-performance' as any)}/>
    <MenuRow icon="cash-outline" title="Earnings and payouts" onPress={()=>router.push('/earnings' as any)}/>
    <Btn ghost title="Cancel Pro" onPress={async()=>{try{await api('/api/pro/cancel',{method:'POST',body:{}});Alert.alert(t('Done'),t('Artiva Pro cancelled.'));}catch(e:any){Alert.alert(t('Not available yet'),e.message);}}}/>
  </DetailScreen>;
}
