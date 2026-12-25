import React,{useState} from 'react';
import {Text,Alert} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {s,Page,Btn,Chips,MenuRow} from '../src/components/ui';
import {api} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {t,useI18n,LANGS,Lang} from '../src/lib/i18n';
export default function Settings(){
  const router=useRouter(); const A=useAuth(); const {lang,setLang}=useI18n(); const [wa,setWa]=useState('On');
  return <Page><Stack.Screen options={{title:t('Settings')}}/>
    <MenuRow icon="person-outline" title="Account" sub={A.user?.email||''} onPress={()=>router.push('/(tabs)/profile')}/>
    <Text style={s.h2}>{t('Language')}</Text>
    <Chips options={LANGS.map(l=>l[1])} value={LANGS.find(l=>l[0]===lang)?.[1]} onChange={async(v:string)=>{const code=(LANGS.find(l=>l[1]===v)?.[0]||'en') as Lang;setLang(code);try{await api('/api/auth/me/language',{method:'PATCH',body:{language:code}});}catch{}}}/>
    <Text style={s.sub}>{t('Language applies across the app now. Your preference is also saved to your account.')}</Text>
    <Text style={s.h2}>{t('WhatsApp alerts')}</Text>
    <Chips options={['On','Off']} value={wa} onChange={async(v:string)=>{setWa(v);try{await api('/api/notifications/preferences',{method:'PATCH',body:{whatsappOptIn:v==='On'}});}catch(e:any){Alert.alert(t('Could not save'),e.message);}}}/>
    <MenuRow icon="lock-closed-outline" title="Security" sub="Password reset by email" onPress={async()=>{if(A.user?.email){await A.reset(A.user.email);Alert.alert(t('Check your email'),t('Reset link sent.'));}}}/>
    <MenuRow icon="help-buoy-outline" title="Support" onPress={()=>router.push('/support')}/>
    <MenuRow icon="document-text-outline" title="Terms & privacy" onPress={()=>router.push('/help')}/>
    <Btn ghost title="Delete account" onPress={()=>Alert.alert(t('Delete account'),t('Account deletion is handled by support to protect escrow and records. Open a support ticket and we will process it.'),[{text:t('Open support'),onPress:()=>router.push('/support')},{text:t('Cancel')}])}/>
  </Page>;
}
