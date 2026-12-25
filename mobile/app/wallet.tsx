import React from 'react';
import {View,Text} from 'react-native';
import {Stack} from 'expo-router';
import {C,asList,naira,pick} from '../src/lib/theme';
import {s,Page,Async,Empty,useApi,ItemCard,FeeNote} from '../src/components/ui';
import {t} from '../src/lib/i18n';
export default function Wallet(){
  const st=useApi('/api/wallet/me'); const pay=useApi('/api/clients/me/payments?limit=50');
  const w=st.data?.data||st.data||{}; const tx=asList(w.transactions||pay.data?.data||pay.data);
  return <Page state={st}><Stack.Screen options={{title:t('Wallet & Earnings')}}/>
    <View style={{backgroundColor:C.teal,borderRadius:18,padding:20,gap:6}}>
      <Text style={{color:'#CCFBF1'}}>{t('Balance')}</Text>
      <Text style={{color:'#fff',fontSize:32,fontWeight:'800'}}>{naira(pick(w,['balanceKobo','balance','availableKobo'],'0'))}</Text>
      <Text style={{color:'#CCFBF1'}}>{t('Credits apply at checkout. Payouts go to your verified bank account.')}</Text>
    </View>
    <FeeNote/>
    <Text style={s.h2}>{t('Recent Transactions')}</Text>
    <Async state={st}>{tx.length?tx.map((t:any,i:number)=><ItemCard key={t.id||i} item={t}/>):<Empty icon="wallet-outline" title="No transactions yet"/>}</Async>
  </Page>;
}
