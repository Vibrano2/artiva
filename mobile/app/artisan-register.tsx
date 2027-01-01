import React,{useState} from 'react';
import {View,Text,Alert,Pressable,Image} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import {Ionicons} from '@expo/vector-icons';
import {C,TRADES,pick} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,Chips,useApi} from '../src/components/ui';
import {api,apiUpload,enc} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {t} from '../src/lib/i18n';

// Artisan registration per mockup sheet 1: account, trade, ID upload,
// review. Submits to POST /api/artisans (pending, unverified, no jobs
// until an admin approves; self-approval is impossible server-side),
// then uploads the ID document to POST /api/artisans/:uid/id-document.
const STEPS=['Your details','Select your trade','Upload ID document','Review your profile'];
export default function ArtisanRegister(){
  const router=useRouter(); const A=useAuth();
  const mine=useApi(A.user?`/api/artisans/${enc(A.user.uid)}`:null);
  const existing=mine.data?.data?.profile||mine.data?.profile||null;
  const [step,setStep]=useState(0);
  const [first,setFirst]=useState(''); const [last,setLast]=useState('');
  const [trade,setTrade]=useState('Plumbers');
  const [city,setCity]=useState(''); const [area,setArea]=useState('');
  const [years,setYears]=useState(''); const [rate,setRate]=useState('');
  const [services,setServices]=useState(''); const [tagline,setTagline]=useState('');
  const [nin,setNin]=useState(''); const [consent,setConsent]=useState(false);
  const [idFile,setIdFile]=useState<any>(null);
  const [busy,setBusy]=useState(false); const [err,setErr]=useState('');
  const [done,setDone]=useState(false);

  if(!A.user) return <Page><Stack.Screen options={{title:t('Become an artisan')}}/>
    <Empty icon="construct-outline" title="Sign in with your phone first" sub="Artisan registration needs a verified phone number."/>
    <Btn title="Continue with phone" onPress={()=>router.push('/auth?mode=artisan')}/></Page>;

  if(done||existing) return <Page state={mine}><Stack.Screen options={{title:t('Become an artisan')}}/>
    <View style={[s.card,{alignItems:'center',paddingVertical:28}]}>
      <Ionicons name="hourglass-outline" size={44} color={C.teal}/>
      <Text style={s.h2}>{t('Profile submitted for verification')}</Text>
      <Text style={[s.sub,{textAlign:'center'}]}>{t('Your artisan profile is pending and unverified. You will not receive jobs until Artiva approves your profile. We may call your phone to check your details.')}</Text>
      <View style={s.badge}><Text style={{color:C.amber,fontFamily:'PlusJakartaSans-Bold',fontWeight:'700'}}>{t('Status')}: {t(String(pick(existing||{},['verification_status','verificationStatus'],'pending')))}</Text></View>
    </View>
    <Btn ghost title="Back to profile" onPress={()=>router.push('/(tabs)/profile')}/>
  </Page>;

  const pickId=async()=>{
    const perm=await ImagePicker.requestMediaLibraryPermissionsAsync();
    if(!perm.granted){ setErr(t('Photo permission is needed to upload your ID.')); return; }
    const r=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],quality:0.8});
    if(!r.canceled&&r.assets?.[0]){
      const a=r.assets[0];
      setIdFile({uri:a.uri,name:a.fileName||'id-document.jpg',type:a.mimeType||'image/jpeg'});
      setErr('');
    }
  };

  const validateStep=():string=>{
    if(step===0){
      if(!first.trim()) return t('Enter your first name.');
      if(!city.trim()) return t('Select your service city. Location is never assigned automatically.');
      if(nin.replace(/\D/g,'').length!==11) return t('A valid 11-digit NIN is required for verification.');
      if(!consent) return t('Please accept the NDPR consent to continue.');
    }
    if(step===2&&!idFile) return t('Upload a clear photo of a valid ID to continue.');
    return '';
  };
  const next=()=>{ const problem=validateStep(); if(problem){setErr(problem);return;} setErr(''); setStep(Math.min(3,step+1)); };

  const submit=async()=>{
    setBusy(true); setErr('');
    try{
      await api('/api/artisans',{method:'POST',body:{
        first_name:first.trim(),last_name:last.trim(),trade,
        experience_years:Number(years||0),hourly_rate:Number(rate||0),
        services:services.split(',').map(x=>x.trim()).filter(Boolean),
        tagline:tagline.trim(),nin:nin.replace(/\D/g,''),
        location:{city:city.trim(),area:area.trim()},
        ndpr_consent:true,
      }});
      if(idFile) await apiUpload(`/api/artisans/${enc(A.user.uid)}/id-document`,idFile);
      await A.refresh(); setDone(true);
    }catch(e:any){ setErr(e.message||t('Registration could not be submitted')); }
    setBusy(false);
  };

  return <Page><Stack.Screen options={{title:t('Become an artisan')}}/>
    <View style={[s.row,{justifyContent:'center',gap:14}]}>
      {STEPS.map((label,i)=><View key={label} style={{alignItems:'center',gap:4}}>
        <View style={{width:30,height:30,borderRadius:15,alignItems:'center',justifyContent:'center',backgroundColor:i<=step?C.teal:C.line}}>
          <Text style={{color:i<=step?'#fff':C.muted,fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800'}}>{i+1}</Text></View>
      </View>)}
    </View>
    <Text style={s.h1}>{t(STEPS[step])}</Text>
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}

    {step===0?<View style={{gap:12}}>
      <Field label="First name" value={first} onChangeText={setFirst} placeholder="e.g. Adeola" autoCapitalize="words"/>
      <Field label="Last name" value={last} onChangeText={setLast} placeholder="e.g. Johnson" autoCapitalize="words"/>
      <Field label="Phone number" value={A.user.phoneNumber||''} editable={false}/>
      <Field label="Service city" value={city} onChangeText={setCity} placeholder="e.g. Abuja"/>
      <Field label="Service area" value={area} onChangeText={setArea} placeholder="e.g. Life Camp"/>
      <Field label="Years of experience" value={years} onChangeText={setYears} keyboardType="numeric" placeholder="5"/>
      <Field label="Hourly rate (₦, optional)" value={rate} onChangeText={setRate} keyboardType="numeric" placeholder="5000"/>
      <Field label="Services (comma separated)" value={services} onChangeText={setServices} placeholder="Pipe installation, Leak repair"/>
      <Field label="Tagline (optional)" value={tagline} onChangeText={setTagline} placeholder="What clients should know"/>
      <Field label="NIN (11 digits)" value={nin} onChangeText={(v:string)=>setNin(v.replace(/\D/g,'').slice(0,11))} keyboardType="number-pad" placeholder="12345678901"/>
      <Pressable onPress={()=>setConsent(!consent)} style={[s.row,{alignItems:'flex-start'}]}>
        <View style={{width:24,height:24,borderRadius:6,borderWidth:2,borderColor:C.teal,backgroundColor:consent?C.teal:'#fff',alignItems:'center',justifyContent:'center'}}>
          {consent?<Ionicons name="checkmark" size={16} color="#fff"/>:null}</View>
        <Text style={[s.sub,{flex:1}]}>{t('I consent to Artiva processing my details for artisan verification under the NDPR.')}</Text>
      </Pressable>
    </View>:null}

    {step===1?<View style={{gap:12}}>
      <Text style={s.sub}>{t('Choose the trade that best describes your primary skill. Choosing the right trade helps clients find you easily.')}</Text>
      <Chips options={TRADES} value={trade} onChange={setTrade}/>
    </View>:null}

    {step===2?<View style={{gap:12}}>
      <Text style={s.sub}>{t('Upload a clear photo of a valid ID. Accepted: NIN slip, driver licence, voter card, international passport. Maximum 5 MB.')}</Text>
      {idFile?<Image source={{uri:idFile.uri}} style={{width:'100%',height:220,borderRadius:16}} resizeMode="cover"/>:null}
      <Btn ghost title={idFile?'Choose a different photo':'Upload ID'} onPress={pickId}/>
      {idFile?<Text style={s.sub}>{idFile.name}</Text>:null}
    </View>:null}

    {step===3?<View style={[s.card,{gap:8}]}>
      <Text style={s.h2}>{t('Basic information')}</Text>
      <Text style={s.sub}>{t('Full name')}: {first} {last}</Text>
      <Text style={s.sub}>{t('Trade')}: {t(trade)}</Text>
      <Text style={s.sub}>{t('Phone number')}: {A.user.phoneNumber||''}</Text>
      <Text style={s.sub}>{t('Location')}: {[area,city].filter(Boolean).join(', ')}</Text>
      <Text style={s.sub}>{t('ID document')}: {idFile?t('Ready to upload'):t('Not selected')}</Text>
      <Text style={[s.sub,{color:C.amber,fontFamily:'PlusJakartaSans-SemiBold',fontWeight:'600'}]}>{t('After you submit, your profile stays pending and unverified until Artiva approves it. No jobs until approval.')}</Text>
    </View>:null}

    {step<3?<Btn title="Next" onPress={next}/>
      :<Btn disabled={busy} title={busy?'Submitting...':'Create artisan profile'} onPress={submit}/>}
    {step>0?<Btn ghost disabled={busy} title="Back" onPress={()=>setStep(step-1)}/>:null}
  </Page>;
}
