import React,{useState} from 'react';
import {Text,Alert,View} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {asList} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,useApi,ItemCard,MenuRow,SectionHead,HeroPanel} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {t} from '../src/lib/i18n';
export default function Safety(){const router=useRouter();
  const st=useApi('/api/safety/centre'); const contacts=useApi('/api/safety/emergency-contacts');
  const [name,setName]=useState(''); const [phone,setPhone]=useState(''); const [editId,setEditId]=useState('');
  const list=asList(contacts.data?.data||contacts.data);
  const centre=st.data?.data||st.data||{};
  const reports=asList(centre.reports); const incidents=asList(centre.incidents||centre.sos_incidents);
  const save=async()=>{try{
    if(editId)await api(`/api/safety/emergency-contacts/${enc(editId)}`,{method:'PATCH',body:{name,phone}});
    else await api('/api/safety/emergency-contacts',{method:'POST',body:{name,phone}});
    setName('');setPhone('');setEditId('');contacts.reload();}
    catch(e:any){Alert.alert(t('Could not save'),e.message);}};
  return <Page state={st}><Stack.Screen options={{title:t('Safety Centre')}}/>
    <HeroPanel title="Safety Centre" sub="Emergency contacts, arrival codes, share-trip links, report/block and SOS. SOS never notifies the other party."/>
    <Text style={s.sub}>{t('In immediate danger, call 112.')}</Text>
    <SectionHead title="Emergency contacts"/>
    <Async state={contacts}>{list.length?list.map((c:any,i:number)=><View key={c.id||i} style={{gap:8}}>
      <ItemCard item={c}/>
      <Btn ghost title="Edit contact" onPress={()=>{setEditId(c.id);setName(c.name||'');setPhone(c.phone||'');}}/>
      <Btn ghost title="Delete contact" onPress={async()=>{try{await api(`/api/safety/emergency-contacts/${enc(c.id)}`,{method:'DELETE'});contacts.reload();}
        catch(e:any){Alert.alert(t('Could not delete'),e.message);}}}/>
    </View>):<Empty icon="shield-outline" title="No emergency contacts"/>}</Async>
    <Field label="Name" value={name} onChangeText={setName} placeholder="Contact name"/>
    <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+234..."/>
    <Btn title={editId?'Save contact':'Add emergency contact'} disabled={!name||!phone} onPress={save}/>
    <SectionHead title="My reports"/>
    {reports.length?reports.map((r:any,i:number)=><ItemCard key={r.id||i} item={r}/>)
      :<Empty icon="flag-outline" title="No reports" sub="Reports you make from a profile or chat appear here."/>}
    <SectionHead title="SOS incidents"/>
    {incidents.length?incidents.map((r:any,i:number)=><ItemCard key={r.id||i} item={r}/>)
      :<Empty icon="alert-circle-outline" title="No SOS incidents"/>}
    <MenuRow icon="ban-outline" title="Blocked users" onPress={()=>router.push('/blocked' as any)}/>
    <MenuRow icon="link-outline" title="Shared job status" sub="Open a share link" onPress={()=>router.push('/shared-status' as any)}/>
    <MenuRow icon="shield-checkmark-outline" title="Safety and security" sub="How Artiva protects jobs" onPress={()=>router.push('/legal?section=Security' as any)}/>
  </Page>;
}
