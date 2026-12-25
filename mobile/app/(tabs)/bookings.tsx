import React,{useState} from 'react';
import {Text} from 'react-native';
import {useRouter} from 'expo-router';
import {asList} from '../../src/lib/theme';
import {s,Page,Async,Empty,ItemCard,useApi,Chips,Btn} from '../../src/components/ui';
import {useAuth} from '../../src/lib/auth';
import {t} from '../../src/lib/i18n';
export default function Bookings(){
  const router=useRouter(); const {user}=useAuth(); const [tab,setTab]=useState('Active');
  const st=useApi(user?'/api/jobs':null);
  const all=asList(st.data);
  const list=all.filter((j:any)=>{ const x=String(j.status||'').toLowerCase();
    return tab==='Active'? !['completed','cancelled','disputed'].includes(x) : tab==='Completed'? x==='completed' : x==='disputed'; });
  if(!user) return <Page><Text style={[s.h1,{marginTop:24}]}>{t('My Bookings')}</Text><Empty title="Sign in to see bookings"/><Btn title="Log in" onPress={()=>router.push('/auth')}/></Page>;
  return <Page state={st}>
    <Text style={[s.h1,{marginTop:24}]}>{t('My Bookings')}</Text>
    <Chips options={['Active','Completed','Disputed']} value={tab} onChange={setTab}/>
    <Async state={st}>{list.length?list.map((j:any,i:number)=><ItemCard key={j.id||i} item={j} onPress={()=>router.push({pathname:'/job',params:{id:j.id}})}/>)
      :<Empty icon="briefcase-outline" title={t(tab==='Active'?'No active bookings':tab==='Completed'?'No completed bookings':'No disputed bookings')}/>}</Async>
  </Page>;
}
