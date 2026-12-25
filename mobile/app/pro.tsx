import React from 'react';
import {Text,Alert} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import {DetailScreen} from '../src/components/list';
import {Btn,s} from '../src/components/ui';
import {api} from '../src/lib/api';
export default function Pro(){
  return <DetailScreen title="Artiva Pro" path="/api/pro/state">
    <Text style={s.sub}>Lower commission, ranking boost and profile analytics. Subscription opens when pricing is set.</Text>
    <Btn title="Subscribe with Paystack" onPress={async()=>{try{const d=await api('/api/pro/checkout',{method:'POST',body:{}});const u=d.authorizationUrl||d.url;if(u)await WebBrowser.openBrowserAsync(u);else Alert.alert('Not available yet','Pro pricing is not set.');}catch(e:any){Alert.alert('Not available yet',e.message);}}}/>
  </DetailScreen>;
}
