import React,{useState} from 'react';
import {Text,Alert} from 'react-native';
import {useRouter} from 'expo-router';
import {TRADES} from '../../src/lib/theme';
import {s,Page,Btn,Field,Chips} from '../../src/components/ui';
import {api} from '../../src/lib/api';
import {useAuth} from '../../src/lib/auth';
import {t} from '../../src/lib/i18n';
export default function Post(){
  const router=useRouter(); const {user}=useAuth();
  const [trade,setTrade]=useState('Plumbers'); const [title,setTitle]=useState(''); const [desc,setDesc]=useState('');
  const [budget,setBudget]=useState(''); const [loc,setLoc]=useState(''); const [busy,setBusy]=useState(false); const [err,setErr]=useState('');
  const submit=async()=>{ if(!user)return router.push('/auth'); setBusy(true); setErr('');
    try{ const d=await api('/api/jobs',{method:'POST',body:{trade,category:trade,title,description:desc,budget:Math.round(Number(budget||0)*100),location:loc}});
      Alert.alert(t('Job posted'),t('Artisans can now send sealed quotes.')); router.push({pathname:'/job',params:{id:d.id||d.jobId||d.job?.id}});
    }catch(e:any){ setErr(e.message); } setBusy(false); };
  return <Page>
    <Text style={[s.h1,{marginTop:24}]}>{t('Post a Job')}</Text>
    <Text style={s.sub}>{t('Describe the work. Quotes stay sealed until you compare them.')}</Text>
    <Chips options={TRADES} value={trade} onChange={setTrade}/>
    <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Leaking pipe repair"/>
    <Field label="Description" value={desc} onChangeText={setDesc} multiline placeholder="What needs doing?"/>
    <Field label="Budget (₦)" value={budget} onChangeText={setBudget} keyboardType="numeric" placeholder="5000"/>
    <Field label="Location" value={loc} onChangeText={setLoc} placeholder="Area, city"/>
    {err?<Text style={{color:'#DC2626'}}>{err}</Text>:null}
    <Btn disabled={busy||!title} title={busy?'Posting...':'Submit Request'} onPress={submit}/>
    <Btn ghost title="AI job helper" onPress={()=>router.push('/job-helper')}/>
  </Page>;
}
