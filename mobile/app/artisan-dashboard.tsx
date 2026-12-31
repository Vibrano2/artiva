import React from 'react';
import {View,Text} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {C,naira,pick,asList} from '../src/lib/theme';
import {s,Page,Async,useApi,MenuRow,FeeNote} from '../src/components/ui';
import {t} from '../src/lib/i18n';

function Stat({label,value}:{label:string;value:string}){
  return <View style={[s.card,{flex:1,alignItems:'center'}]}>
    <Text style={{fontSize:22,fontWeight:'800',color:C.ink}}>{value}</Text>
    <Text style={[s.sub,{textAlign:'center'}]}>{t(label)}</Text>
  </View>;
}
export default function Dash(){
  const router=useRouter();
  const st=useApi('/api/artisans/me/earnings');
  const trust=useApi('/api/artisans/me/trust');
  const inbox=useApi('/api/quotes/inbox');
  const jobs=useApi('/api/jobs');
  const e=st.data?.data?.earnings||st.data?.data||st.data||{};
  const invitations=asList(inbox.data?.data?.invitations||inbox.data?.data||inbox.data);
  const newRequests=invitations.filter((x:any)=>x.status==='invited'&&x.quote_status==='open').length;
  const myJobs=asList(jobs.data?.data?.jobs||jobs.data?.data||jobs.data);
  const activeJobs=myJobs.filter((j:any)=>!['completed','cancelled','disputed'].includes(String(j.status||'').toLowerCase())).length;
  return <Page state={st}><Stack.Screen options={{title:t('Artisan Dashboard')}}/>
    <View style={{backgroundColor:C.teal,borderRadius:18,padding:20,gap:4}}>
      <Text style={{color:C.onDarkMuted}}>{t('Total Earnings')}</Text>
      <Text style={{color:'#fff',fontSize:30,fontWeight:'800'}}>{naira(e.total_earned?.kobo??pick(e,['totalKobo','totalEarningsKobo'],'0'))}</Text>
      <Text style={{color:C.onDarkMuted}}>{t('Real earnings only, from released escrow.')}</Text>
      <Text style={{color:C.onDarkMuted}}>{t('This month')}: {naira(e.earned_this_month?.kobo??0)}</Text>
    </View>
    <View style={s.row}>
      <Stat label="Active jobs" value={jobs.loading?'…':String(activeJobs)}/>
      <Stat label="New requests" value={inbox.loading?'…':String(newRequests)}/>
      <Stat label="Completed jobs" value={String(e.completed_jobs??0)}/>
    </View>
    <Async state={trust}><Text style={s.sub}>{t('Trust tier')}: {String(pick(trust.data?.data||trust.data||{},['tier','level'],'—'))}</Text></Async>
    <FeeNote/>
    <MenuRow icon="document-text-outline" title="Quote inbox" sub="Sealed quote requests from clients" onPress={()=>router.push('/quote-inbox')}/>
    <MenuRow icon="construct-outline" title="My services" onPress={()=>router.push('/my-services')}/>
    <MenuRow icon="wallet-outline" title="Wallet credit" sub="Withdrawable credit, bank account and payouts" onPress={()=>router.push('/wallet')}/>
    <MenuRow icon="school-outline" title="Academy" onPress={()=>router.push('/academy')}/>
    <MenuRow icon="star-outline" title="Artiva Pro" onPress={()=>router.push('/pro')}/>
  </Page>;
}
