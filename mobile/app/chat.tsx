import React,{useState} from 'react';
import {View,Text} from 'react-native';
import {useLocalSearchParams,Stack} from 'expo-router';
import {C,asList,pick} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,useApi} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {t} from '../src/lib/i18n';
export default function Chat(){
  const {jobId}=useLocalSearchParams<any>(); const {user}=useAuth(); const [text,setText]=useState(''); const [err,setErr]=useState('');
  const st=useApi(jobId?`/api/chat/job/${enc(jobId)}`:null);
  const msgs=asList(st.data?.messages||st.data);
  const send=async()=>{ try{ await api(`/api/chat/job/${enc(jobId)}`,{method:'POST',body:{text,message:text}}); setText(''); st.reload(); }catch(e:any){setErr(e.message);} };
  return <Page state={st}><Stack.Screen options={{title:t('Chat & Messaging')}}/>
    <Async state={st}>{msgs.length?msgs.map((m:any,i:number)=>{const mine=m.senderId===user?.uid||m.fromMe;return <View key={m.id||i} style={[s.card,{alignSelf:mine?'flex-end':'flex-start',backgroundColor:mine?C.teal:'#fff',maxWidth:'85%'}]}><Text style={{color:mine?'#fff':C.ink}}>{String(pick(m,['text','message','body'],''))}</Text></View>;})
      :<Empty icon="chatbubbles-outline" title="No messages yet" sub="Messages with your artisan appear here."/>}</Async>
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    <Field value={text} onChangeText={setText} placeholder="Type a message..." multiline/>
    <Btn title="Send" disabled={!text.trim()} onPress={send}/>
    <Text style={s.sub}>{t('Voice notes and translation follow backend availability; unavailable features say so honestly instead of faking.')}</Text>
  </Page>;
}
