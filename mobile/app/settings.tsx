import React,{useState} from 'react';
import {Text,Alert} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {s,Page,Btn,Chips,MenuRow} from '../src/components/ui';
import {api} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
const LANGS=[['en','English'],['ha','Hausa'],['yo','Yoruba'],['ig','Igbo'],['pcm','Pidgin']];
export default function Settings(){
  const router=useRouter(); const A=useAuth(); const [lang,setLang]=useState('en'); const [wa,setWa]=useState('On');
  return <Page><Stack.Screen options={{title:'Settings'}}/>
    <MenuRow icon="person-outline" title="Account" sub={A.user?.email||''} onPress={()=>router.push('/(tabs)/profile')}/>
    <Text style={s.h2}>Language</Text>
    <Chips options={LANGS.map(l=>l[1])} value={LANGS.find(l=>l[0]===lang)?.[1]} onChange={async(v:string)=>{const code=LANGS.find(l=>l[1]===v)?.[0]||'en';setLang(code);try{await api('/api/auth/me/language',{method:'PATCH',body:{language:code}});}catch{}}}/>
    <Text style={s.sub}>Full in-app translation follows the web locales; your preference is saved to your account.</Text>
    <Text style={s.h2}>WhatsApp alerts</Text>
    <Chips options={['On','Off']} value={wa} onChange={async(v:string)=>{setWa(v);try{await api('/api/notifications/preferences',{method:'PATCH',body:{whatsappOptIn:v==='On'}});}catch(e:any){Alert.alert('Could not save',e.message);}}}/>
    <MenuRow icon="lock-closed-outline" title="Security" sub="Password reset by email" onPress={async()=>{if(A.user?.email){await A.reset(A.user.email);Alert.alert('Check your email','Reset link sent.');}}}/>
    <MenuRow icon="help-buoy-outline" title="Support" onPress={()=>router.push('/support')}/>
    <MenuRow icon="document-text-outline" title="Terms & privacy" onPress={()=>router.push('/help')}/>
    <Btn ghost title="Delete account" onPress={()=>Alert.alert('Delete account','Account deletion is handled by support to protect escrow and records. Open a support ticket and we will process it.',[{text:'Open support',onPress:()=>router.push('/support')},{text:'Cancel'}])}/>
  </Page>;
}
