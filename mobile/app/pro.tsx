import React from 'react';
import {Text,Alert} from 'react-native';
import {Linking} from 'react-native';
import {DetailScreen} from '../src/components/list';
import {Btn,s,FeeNote} from '../src/components/ui';
import {t} from '../src/lib/i18n';
import {api} from '../src/lib/api';
export default function Pro(){
  return <DetailScreen title="Artiva Pro" path="/api/pro/state">
    <Text style={s.sub}>{t('Pro lowers your commission from 10% to 7%, with ranking boost and profile analytics. Subscription opens when pricing is set.')}</Text>
    <FeeNote/>
    <Btn title="Subscribe with Paystack" onPress={async()=>{try{const d=await api('/api/pro/checkout',{method:'POST',body:{}});const u=d.authorizationUrl||d.url;if(u)await Linking.openURL(u);else Alert.alert(t('Not available yet'),t('Pro pricing is not set.'));}catch(e:any){Alert.alert(t('Not available yet'),e.message);}}}/>
  </DetailScreen>;
}
