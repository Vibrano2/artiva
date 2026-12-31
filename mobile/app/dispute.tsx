import React,{useState} from 'react';
import {Text,Alert} from 'react-native';
import {useLocalSearchParams,Stack} from 'expo-router';
import {asList} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,Chips,useApi} from '../src/components/ui';
import {DisputeCard} from '../src/components/cards';
import {api,enc} from '../src/lib/api';
import {t} from '../src/lib/i18n';
export default function Dispute(){
  const {jobId}=useLocalSearchParams<any>(); const [reason,setReason]=useState('Incomplete work'); const [detail,setDetail]=useState('');
  const st=useApi(jobId?`/api/disputes/job/${enc(jobId)}`:null); const list=asList(st.data);
  const submit=async()=>{ try{ await api('/api/disputes',{method:'POST',body:{jobId,reason,description:detail}}); Alert.alert(t('Dispute submitted'),t('Escrow stays frozen while Artiva reviews.')); st.reload(); }catch(e:any){Alert.alert(t('Could not submit'),e.message);} };
  return <Page state={st}><Stack.Screen options={{title:t('Dispute')}}/>
    <Text style={s.h2}>{t('Raise a Dispute')}</Text>
    <Chips options={['Incomplete work','Poor quality','Artisan did not show','Price disagreement','Other']} value={reason} onChange={setReason}/>
    <Field label="What happened?" value={detail} onChangeText={setDetail} multiline placeholder="Describe the issue"/>
    <Btn title="Submit Dispute" disabled={!detail} onPress={submit}/>
    <Text style={s.h2}>{t('Dispute Details')}</Text>
    <Async state={st}>{list.length?list.map((d:any,i:number)=><DisputeCard key={d.id||i} item={d}/>):<Empty title="No dispute on this job"/>}</Async>
  </Page>;
}
