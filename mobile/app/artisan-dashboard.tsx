import React from 'react';
import {View,Text} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {C,naira,pick} from '../src/lib/theme';
import {s,Page,Async,useApi,MenuRow} from '../src/components/ui';
export default function Dash(){
  const router=useRouter(); const st=useApi('/api/artisans/me/earnings'); const trust=useApi('/api/artisans/me/trust');
  const e=st.data?.data||st.data||{};
  return <Page state={st}><Stack.Screen options={{title:'Artisan Dashboard'}}/>
    <View style={{backgroundColor:C.teal,borderRadius:18,padding:20,gap:4}}>
      <Text style={{color:'#CCFBF1'}}>Total Earnings</Text>
      <Text style={{color:'#fff',fontSize:30,fontWeight:'800'}}>{naira(pick(e,['totalKobo','totalEarningsKobo','total'],'0'))}</Text>
      <Text style={{color:'#CCFBF1'}}>Real earnings only, from released escrow.</Text>
    </View>
    <Async state={trust}><Text style={s.sub}>Trust tier: {String(pick(trust.data?.data||trust.data||{},['tier','level'],'—'))}</Text></Async>
    <MenuRow icon="document-text-outline" title="Quote inbox" onPress={()=>router.push('/quote-inbox')}/>
    <MenuRow icon="construct-outline" title="My services" onPress={()=>router.push('/my-services')}/>
    <MenuRow icon="wallet-outline" title="Payouts & receipts" onPress={()=>router.push('/wallet')}/>
    <MenuRow icon="school-outline" title="Academy" onPress={()=>router.push('/academy')}/>
    <MenuRow icon="star-outline" title="Artiva Pro" onPress={()=>router.push('/pro')}/>
  </Page>;
}
