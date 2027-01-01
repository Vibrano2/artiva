import React,{useEffect,useState} from 'react';
import {Text,Alert,View} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import {Stack,useRouter} from 'expo-router';
import {C,TRADES} from '../src/lib/theme';
import {s,Page,Btn,Chips,MenuRow,Field,Empty,StatusChip} from '../src/components/ui';
import {api,apiUpload,enc} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {t,useI18n,LANGS,Lang} from '../src/lib/i18n';
import {PrivacySecurityPanel,DeleteAccountPanel} from '../src/components/batch9';
export default function Settings(){
  const router=useRouter(); const A=useAuth(); const {lang,setLang}=useI18n();
  const [wa,setWa]=useState('On'); const [push,setPush]=useState('On');
  const [busy,setBusy]=useState(false);
  const p=A.profile||{}; const isArtisan=p.role==='artisan'||p.isArtisan;
  const paused=p.account_paused===true||p.paused===true;
  // Profile setup
  const [firstName,setFirstName]=useState(''); const [lastName,setLastName]=useState('');
  const [city,setCity]=useState(''); const [area,setArea]=useState('');
  useEffect(()=>{ setFirstName(p.first_name||''); setLastName(p.last_name||'');
    setCity(p.location?.city||''); setArea(p.location?.area||''); },[A.profile?.uid]);
  // Saved addresses + preferences
  const [addresses,setAddresses]=useState<any[]>([]);
  const [addr,setAddr]=useState({id:'',label:'Home',address:'',area:'',city:'',access_notes:''});
  const [preferredTime,setPreferredTime]=useState('Flexible');
  const [preferredTrades,setPreferredTrades]=useState<string[]>([]);
  const [accessNotes,setAccessNotes]=useState('');
  const loadCustomer=async()=>{
    try{ const d=await api('/api/clients/me/addresses'); setAddresses(d?.data?.addresses||[]); }catch{}
    try{ const d=await api('/api/clients/me/preferences'); const pr=d?.data?.preferences||{};
      setPreferredTrades(pr.preferred_trades||[]); setAccessNotes(pr.access_notes||'');
      setPreferredTime({flexible:'Flexible',morning:'Morning',afternoon:'Afternoon',evening:'Evening'}[pr.preferred_time as string]||'Flexible');
    }catch{}
    try{ const d=await api('/api/notifications/preferences'); const pr=d?.data||{};
      if(typeof pr.whatsappOptIn==='boolean') setWa(pr.whatsappOptIn?'On':'Off');
      if(typeof pr.pushOptIn==='boolean') setPush(pr.pushOptIn?'On':'Off');
    }catch{}
  };
  useEffect(()=>{ if(A.user) loadCustomer(); },[A.user?.uid]);
  const saveProfile=async()=>{
    if(!firstName.trim()){Alert.alert(t('Profile setup'),t('Add your first name so artisans know who they are meeting.'));return;}
    setBusy(true);
    try{
      await api('/api/auth/me/profile',{method:'PATCH',body:{first_name:firstName.trim(),last_name:lastName.trim()}});
      if(city.trim()||area.trim()) await api('/api/auth/me/location',{method:'PATCH',body:{location:{city:city.trim(),area:area.trim()}}});
      Alert.alert(t('Profile setup'),t('Profile saved.')); A.refresh?.();
    }catch(e:any){Alert.alert(t('Profile setup'),e.message);}
    setBusy(false);
  };
  const saveAddress=async(makeDefault=false)=>{
    setBusy(true);
    try{
      const body={label:addr.label,address:addr.address,area:addr.area,city:addr.city,access_notes:addr.access_notes,is_default:makeDefault};
      if(addr.id) await api(`/api/clients/me/addresses/${enc(addr.id)}`,{method:'PATCH',body});
      else await api('/api/clients/me/addresses',{method:'POST',body});
      setAddr({id:'',label:'Home',address:'',area:'',city:'',access_notes:''});
      await loadCustomer(); Alert.alert(t('Saved addresses'),t('Address saved.'));
    }catch(e:any){Alert.alert(t('Saved addresses'),e.message);}
    setBusy(false);
  };
  const savePreferences=async()=>{
    setBusy(true);
    try{
      await api('/api/clients/me/preferences',{method:'PATCH',body:{
        preferred_trades:preferredTrades,
        preferred_time:preferredTime.toLowerCase(),
        access_notes:accessNotes,
      }});
      Alert.alert(t('Preferences'),t('Preferences saved.'));
    }catch(e:any){Alert.alert(t('Preferences'),e.message);}
    setBusy(false);
  };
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
  if(!A.user) return <Page><Stack.Screen options={{title:t('Settings')}}/>
    <Empty icon="settings-outline" title="Sign in to manage settings"/>
    <Btn title="Log in" onPress={()=>router.push('/auth')}/></Page>;
  return <Page><Stack.Screen options={{title:t('Settings')}}/>
    <MenuRow icon="person-outline" title="Account" sub={A.user?.phoneNumber||p.phone||''} onPress={()=>router.push('/(tabs)/profile')}/>
    <Text style={s.h2}>{t('Profile setup')}</Text>
    {!p.profile_complete&&!p.first_name?<Text style={s.sub}>{t('Finish your profile so artisans know who they are meeting. Sign-in stays by phone code only.')}</Text>:null}
    <Field label="First name" value={firstName} onChangeText={setFirstName} placeholder="First name"/>
    <Field label="Last name" value={lastName} onChangeText={setLastName} placeholder="Last name"/>
    <Field label="City" value={city} onChangeText={setCity} placeholder="For example Abuja"/>
    <Field label="Area" value={area} onChangeText={setArea} placeholder="For example Life Camp"/>
    <Text style={s.sub}>{t('Your phone number is your sign-in and cannot be changed here.')}</Text>
    <Btn disabled={busy} title="Save profile" onPress={saveProfile}/>
    <Text style={s.h2}>{t('Saved addresses')}</Text>
    <Text style={s.sub}>{t('Saved addresses are private. An artisan only sees the address for a job you book with them.')}</Text>
    {addresses.length?addresses.map((a:any)=><View key={a.id} style={[s.card,{gap:8}]}>
      <View style={[s.row,{justifyContent:'space-between'}]}>
        <Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.ink}}>{String(a.label)}</Text>
        {a.is_default?<StatusChip status="default" label={t('Default')}/>:null}
      </View>
      <Text style={s.sub}>{[a.address,a.area,a.city].filter(Boolean).join(', ')}</Text>
      {a.access_notes?<Text style={s.sub}>{String(a.access_notes)}</Text>:null}
      <View style={s.row}>
        <View style={{flex:1}}><Btn ghost title="Edit address" onPress={()=>setAddr({id:a.id,label:a.label||'Home',address:a.address||'',area:a.area||'',city:a.city||'',access_notes:a.access_notes||''})}/></View>
        {!a.is_default?<View style={{flex:1}}><Btn ghost disabled={busy} title="Make default" onPress={async()=>{
          setBusy(true);
          try{ await api(`/api/clients/me/addresses/${enc(a.id)}`,{method:'PATCH',body:{is_default:true}}); await loadCustomer(); }
          catch(e:any){Alert.alert(t('Saved addresses'),e.message);} setBusy(false);
        }}/></View>:null}
        <View style={{flex:1}}><Btn ghost disabled={busy} title="Delete" onPress={async()=>{
          setBusy(true);
          try{ await api(`/api/clients/me/addresses/${enc(a.id)}`,{method:'DELETE'}); await loadCustomer(); }
          catch(e:any){Alert.alert(t('Saved addresses'),e.message);} setBusy(false);
        }}/></View>
      </View>
    </View>):<Empty icon="home-outline" title="No saved addresses yet" sub="Add your home or office to book faster."/>}
    <View style={[s.card,{gap:12}]}>
      <Text style={s.h2}>{t(addr.id?'Edit address':'Add address')}</Text>
      <Chips options={['Home','Office','Other']} value={addr.label} onChange={(v:string)=>setAddr({...addr,label:v})}/>
      <Field label="Street address" value={addr.address} onChangeText={(v:string)=>setAddr({...addr,address:v})} placeholder="Street and house number"/>
      <Field label="Area" value={addr.area} onChangeText={(v:string)=>setAddr({...addr,area:v})}/>
      <Field label="City" value={addr.city} onChangeText={(v:string)=>setAddr({...addr,city:v})}/>
      <Field label="Access notes (optional)" value={addr.access_notes} onChangeText={(v:string)=>setAddr({...addr,access_notes:v})} placeholder="Gate, floor or landmark notes"/>
      <Btn disabled={busy||!addr.address||!addr.area||!addr.city} title={addr.id?'Save address':'Add address'} onPress={()=>saveAddress(false)}/>
      {addr.id?<Btn ghost title="Cancel editing" onPress={()=>setAddr({id:'',label:'Home',address:'',area:'',city:'',access_notes:''})}/>:null}
    </View>
    <Text style={s.h2}>{t('Preferences')}</Text>
    <Text style={s.sub}>{t('Preferred time of day')}</Text>
    <Chips options={['Flexible','Morning','Afternoon','Evening']} value={preferredTime} onChange={setPreferredTime}/>
    <Text style={s.sub}>{t('Services you use often')}</Text>
    <Chips options={TRADES} value={preferredTrades[preferredTrades.length-1]||''}
      onChange={(v:string)=>setPreferredTrades(preferredTrades.includes(v)?preferredTrades.filter(x=>x!==v):[...preferredTrades,v].slice(-10))}/>
    {preferredTrades.length?<Text style={s.sub}>{preferredTrades.join(', ')}</Text>:null}
    <Field label="Access notes for artisans (optional)" value={accessNotes} onChangeText={setAccessNotes} multiline placeholder="For example: call on arrival, dog in compound"/>
    <Btn disabled={busy} title="Save preferences" onPress={savePreferences}/>
    <Text style={s.h2}>{t('Language')}</Text>
    <Chips options={LANGS.map(l=>l[1])} value={LANGS.find(l=>l[0]===lang)?.[1]} onChange={async(v:string)=>{const code=(LANGS.find(l=>l[1]===v)?.[0]||'en') as Lang;setLang(code);try{await api('/api/auth/me/language',{method:'PATCH',body:{language:code}});}catch{}}}/>
    <Text style={s.sub}>{t('Language applies across the app now. Your preference is also saved to your account.')}</Text>
    <Text style={s.h2}>{t('Notifications')}</Text>
    <Text style={s.sub}>{t('Push notifications')}</Text>
    <Chips options={['On','Off']} value={push} onChange={async(v:string)=>{setPush(v);try{await api('/api/notifications/preferences',{method:'PATCH',body:{pushOptIn:v==='On'}});}catch(e:any){Alert.alert(t('Could not save'),e.message);}}}/>
    {isArtisan?<>
      <Text style={s.sub}>{t('WhatsApp alerts')}</Text>
      <Chips options={['On','Off']} value={wa} onChange={async(v:string)=>{setWa(v);try{await api('/api/notifications/preferences',{method:'PATCH',body:{whatsappOptIn:v==='On'}});}catch(e:any){Alert.alert(t('Could not save'),e.message);}}}/>
    </>:null}
    <PrivacySecurityPanel/>
    <Text style={s.h2}>{t('Profile photo')}</Text>
    <Btn ghost title="Upload profile photo" disabled={busy} onPress={uploadAvatar}/>
    <Text style={s.h2}>{t('Pause account')}</Text>
    <Text style={s.sub}>{paused?t('Your account is paused. Existing jobs continue; new posts and bookings are blocked until you resume.'):t('Pausing blocks new posts and bookings. Existing jobs continue.')}</Text>
    <Btn ghost title={paused?'Resume account':'Pause account'} disabled={busy} onPress={togglePause}/>
    <MenuRow icon="help-buoy-outline" title="Support" onPress={()=>router.push('/support')}/>
    <MenuRow icon="document-text-outline" title="Terms & privacy" onPress={()=>router.push('/help')}/>
    <DeleteAccountPanel/>
  </Page>;
}
