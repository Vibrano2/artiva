import React,{useState} from 'react';
import {Text,Alert} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {Stack,useRouter} from 'expo-router';
import {s,Page,Btn,Chips,MenuRow} from '../src/components/ui';
import {api,apiUpload} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {t,useI18n,LANGS,Lang} from '../src/lib/i18n';
export default function Settings(){
  const router=useRouter(); const A=useAuth(); const {lang,setLang}=useI18n(); const [wa,setWa]=useState('On');
  const [busy,setBusy]=useState(false);
  const paused=A.profile?.account_paused===true||A.profile?.paused===true;
  const uploadAvatar=async()=>{
    const perm=await ImagePicker.requestMediaLibraryPermissionsAsync();
    if(!perm.granted){Alert.alert(t('Profile photo'),t('Photo permission is needed to upload your profile photo.'));return;}
    const r=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:0.85,allowsEditing:true,aspect:[1,1]});
    if(r.canceled||!r.assets?.length)return;
    const a=r.assets[0]; setBusy(true);
    try{
      await apiUpload('/api/auth/me/avatar',{uri:a.uri,name:a.fileName||`avatar-${Date.now()}.jpg`,type:a.mimeType||'image/jpeg'});
      Alert.alert(t('Profile photo'),t('Profile photo updated.')); A.refresh?.();
    }catch(e:any){Alert.alert(t('Profile photo'),e?.status===404?t('Profile photo upload is not live on the server yet.'):(e.message||t('Could not upload profile photo.')));}
    setBusy(false);
  };
  const togglePause=async()=>{
    setBusy(true);
    try{
      const r=await api(paused?'/api/auth/me/resume':'/api/auth/me/pause',{method:'POST',body:{}});
      Alert.alert(t(paused?'Resume account':'Pause account'),r?.message||t('Done')); A.refresh?.();
    }catch(e:any){Alert.alert(t('Pause account'),e?.status===404?t('Pause is not live on the server yet.'):(e.message||t('Could not update.')));}
    setBusy(false);
  };
  return <Page><Stack.Screen options={{title:t('Settings')}}/>
    <MenuRow icon="person-outline" title="Account" sub={A.user?.phoneNumber||A.profile?.phone||''} onPress={()=>router.push('/(tabs)/profile')}/>
    <Text style={s.h2}>{t('Language')}</Text>
    <Chips options={LANGS.map(l=>l[1])} value={LANGS.find(l=>l[0]===lang)?.[1]} onChange={async(v:string)=>{const code=(LANGS.find(l=>l[1]===v)?.[0]||'en') as Lang;setLang(code);try{await api('/api/auth/me/language',{method:'PATCH',body:{language:code}});}catch{}}}/>
    <Text style={s.sub}>{t('Language applies across the app now. Your preference is also saved to your account.')}</Text>
    <Text style={s.h2}>{t('WhatsApp alerts')}</Text>
    <Chips options={['On','Off']} value={wa} onChange={async(v:string)=>{setWa(v);try{await api('/api/notifications/preferences',{method:'PATCH',body:{whatsappOptIn:v==='On'}});}catch(e:any){Alert.alert(t('Could not save'),e.message);}}}/>
    <MenuRow icon="lock-closed-outline" title="Security" sub="Sign-in is by phone code only" onPress={()=>router.push('/(tabs)/profile')}/>
    <Text style={s.h2}>{t('Profile photo')}</Text>
    <Btn ghost title="Upload profile photo" disabled={busy} onPress={uploadAvatar}/>
    <Text style={s.h2}>{t('Pause account')}</Text>
    <Text style={s.sub}>{paused?t('Your account is paused. Existing jobs continue; new posts and bookings are blocked until you resume.'):t('Pausing blocks new posts and bookings. Existing jobs continue.')}</Text>
    <Btn ghost title={paused?'Resume account':'Pause account'} disabled={busy} onPress={togglePause}/>
    <MenuRow icon="help-buoy-outline" title="Support" onPress={()=>router.push('/support')}/>
    <MenuRow icon="document-text-outline" title="Terms & privacy" onPress={()=>router.push('/help')}/>
    <Btn ghost title="Delete account" onPress={()=>Alert.alert(t('Delete account'),t('Account deletion is handled by support to protect escrow and records. Open a support ticket and we will process it.'),[{text:t('Open support'),onPress:()=>router.push('/support')},{text:t('Cancel')}])}/>
  </Page>;
}
