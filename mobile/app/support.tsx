import React,{useState} from 'react';
import {Alert} from 'react-native';
import {ListScreen} from '../src/components/list';
import {Btn,Field} from '../src/components/ui';
import {api} from '../src/lib/api';
import {t} from '../src/lib/i18n';
export default function Support(){
  const [subject,setSubject]=useState(''); const [msg,setMsg]=useState('');
  return <ListScreen title="Support" kind="ticket" href="/ticket" path="/api/support/tickets" empty="No support tickets">
    <Field label="Subject" value={subject} onChangeText={setSubject} placeholder="How can we help?"/>
    <Field label="Message" value={msg} onChangeText={setMsg} multiline placeholder="Describe the issue"/>
    <Btn title="Open ticket" disabled={!subject||!msg} onPress={async()=>{try{await api('/api/support/tickets',{method:'POST',body:{subject,message:msg}});Alert.alert(t('Ticket opened'));setSubject('');setMsg('');}catch(e:any){Alert.alert(t('Could not open'),e.message);}}}/>
  </ListScreen>;
}
