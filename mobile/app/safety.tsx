import React,{useState} from 'react';
import {Text,Alert} from 'react-native';
import {Stack} from 'expo-router';
import {asList} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,useApi,ItemCard} from '../src/components/ui';
import {api} from '../src/lib/api';
import {t} from '../src/lib/i18n';
export default function Safety(){
  const st=useApi('/api/safety/centre'); const contacts=useApi('/api/safety/emergency-contacts');
  const [name,setName]=useState(''); const [phone,setPhone]=useState('');
  const list=asList(contacts.data?.data||contacts.data);
  return <Page state={st}><Stack.Screen options={{title:t('Safety Centre')}}/>
    <Text style={s.sub}>{t('Emergency contacts, arrival codes, share-trip links, report/block and SOS live here. SOS never notifies the other party.')}</Text>
    <Text style={s.h2}>{t('Emergency contacts')}</Text>
    <Async state={contacts}>{list.length?list.map((c:any,i:number)=><ItemCard key={c.id||i} item={c}/>):<Empty icon="shield-outline" title="No emergency contacts"/>}</Async>
    <Field label="Name" value={name} onChangeText={setName} placeholder="Contact name"/>
    <Field label="Phone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+234..."/>
    <Btn title="Add emergency contact" disabled={!name||!phone} onPress={async()=>{try{await api('/api/safety/emergency-contacts',{method:'POST',body:{name,phone}});contacts.reload();}catch(e:any){Alert.alert(t('Could not add'),e.message);}}}/>
  </Page>;
}
