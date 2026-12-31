import React,{useState} from 'react';
import {Text} from 'react-native';
import {Stack} from 'expo-router';
import {s,Page,Btn,Field} from '../src/components/ui';
import {api} from '../src/lib/api';
import {C} from '../src/lib/theme';
import {t} from '../src/lib/i18n';
export default function Helper(){
  const [idea,setIdea]=useState(''); const [out,setOut]=useState(''); const [err,setErr]=useState('');
  return <Page><Stack.Screen options={{title:t('AI Job Helper')}}/>
    <Text style={s.sub}>{t('Describe the job in your own words. The helper drafts a clear post; you review before posting.')}</Text>
    <Field label="Your idea" value={idea} onChangeText={setIdea} multiline placeholder="e.g. kitchen tap leaking under sink"/>
    <Btn title="Draft my job post" disabled={!idea} onPress={async()=>{setErr('');try{const d=await api('/api/job-helper/draft',{method:'POST',body:{idea,prompt:idea}});setOut(JSON.stringify(d?.data||d,null,2));}catch(e:any){setErr(e.message);}}}/>
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    {out?<Text style={s.sub}>{out}</Text>:null}
  </Page>;
}
