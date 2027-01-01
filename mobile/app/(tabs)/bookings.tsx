import React,{useState} from 'react';
import {View} from 'react-native';
import {useRouter} from 'expo-router';
import {C,asList} from '../../src/lib/theme';
import {s,Page,Async,Empty,useApi,Chips,Btn,HeroPanel,StatPill,SectionHead} from '../../src/components/ui';
import {BookingCard} from '../../src/components/cards';
import {useAuth} from '../../src/lib/auth';
import {t} from '../../src/lib/i18n';
export default function Bookings(){
  const router=useRouter(); const {user}=useAuth(); const [tab,setTab]=useState('Active');
  const st=useApi(user?'/api/jobs':null);
  const all=asList(st.data);
  const bucket=(j:any)=>{ const x=String(j.status||'').toLowerCase();
    return x==='completed'?'Completed':x==='disputed'?'Disputed':
      ['cancelled'].includes(x)?'Cancelled':'Active'; };
  const list=all.filter((j:any)=>{ const x=String(j.status||'').toLowerCase();
    return tab==='Active'? !['completed','cancelled','disputed'].includes(x) : tab==='Completed'? x==='completed' : x==='disputed'; });
  const count=(name:string)=>all.filter((j:any)=>bucket(j)===name).length;
  if(!user) return <Page>
    <View style={{marginTop:8}}>
      <HeroPanel title="My Bookings"
        sub="Your jobs, quotes and protected payments in one place."
        style={{paddingBottom:42}}/>
    </View>
    <View style={[s.card,{marginTop:-22,marginHorizontal:8,gap:12,borderTopWidth:6,borderTopColor:C.gold}]}>
      <Empty title="Sign in to see bookings"/>
      <Btn variant="yellow" title="Log in" onPress={()=>router.push('/auth')}/>
    </View>
  </Page>;
  return <Page state={st}>
    <View style={{marginTop:8}}>
      <HeroPanel title="My Bookings"
        sub="Track every job from sealed quote to protected payment release."
        style={{paddingBottom:46}}>
        <View style={[s.row,{gap:10,flexWrap:'wrap'}]}>
          <StatPill icon="briefcase-outline" label="Active" value={st.loading?'…':String(count('Active'))}/>
          <StatPill icon="checkmark-circle-outline" label="Completed" value={st.loading?'…':String(count('Completed'))} tone="yellow"/>
          <StatPill icon="alert-circle-outline" label="Disputed" value={st.loading?'…':String(count('Disputed'))}/>
        </View>
      </HeroPanel>
    </View>
    <View style={{marginTop:-26,marginHorizontal:8,backgroundColor:C.card,borderRadius:20,borderWidth:1,borderColor:C.line,padding:14,gap:10,shadowColor:C.tealDeep,shadowOpacity:0.12,shadowRadius:14,shadowOffset:{width:0,height:6},elevation:4}}>
      <Chips options={['Active','Completed','Disputed']} value={tab} onChange={setTab}/>
    </View>
    <SectionHead title={t(tab)+' '+t('bookings')}
      sub={st.loading?t('Loading your bookings...'):list.length===1?t('1 booking'):list.length+' '+t('bookings')}/>
    <Async state={st}>{list.length?list.map((j:any,i:number)=><BookingCard key={j.id||i} item={j} onPress={()=>router.push({pathname:'/job',params:{id:j.id}})}/>)
      :<Empty icon="briefcase-outline" title={t(tab==='Active'?'No active bookings':tab==='Completed'?'No completed bookings':'No disputed bookings')}
        sub={tab==='Active'?'Post a job and matched artisans will appear here.':undefined}
        actionLabel={tab==='Active'?'Post a job':undefined}
        onAction={tab==='Active'?()=>router.push('/(tabs)/post'):undefined}/>}</Async>
  </Page>;
}
