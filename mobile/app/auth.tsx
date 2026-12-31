import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Image,Pressable,ScrollView,TextInput} from 'react-native';
import {useRouter,useLocalSearchParams} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C} from '../src/lib/theme';
import {Btn,Field,s} from '../src/components/ui';
import {useAuth} from '../src/lib/auth';
import {api} from '../src/lib/api';
import {normalizePhoneNG,otpRetryMessage} from '../src/lib/rules';
import {t} from '../src/lib/i18n';

// Phone-only public sign-in (owner rule). No email, Google or Apple here:
// admin and superadmin sign in with email on their separate web hosts.
export default function Auth(){
  const router=useRouter(); const p=useLocalSearchParams<any>();
  const artisanIntent=p.mode==='artisan';
  const [name,setName]=useState('');
  const [phone,setPhone]=useState('');
  const [digits,setDigits]=useState<string[]>(['','','','','','']);
  const [sent,setSent]=useState(false);
  const [phoneOn,setPhoneOn]=useState<boolean|null>(null);
  const [busy,setBusy]=useState(false);
  const [err,setErr]=useState('');
  const [notice,setNotice]=useState('');
  const boxes=useRef<any[]>([]);
  const A=useAuth();

  useEffect(()=>{ api('/api/auth/phone/status',{auth:false})
    .then(d=>setPhoneOn(!!(d?.enabled??d?.data?.enabled)))
    .catch(()=>setPhoneOn(null)); },[]);

  const normalized=normalizePhoneNG(phone);
  const code=digits.join('');

  const fail=(e:any)=>{
    if(e?.status===429||e?.code==='OTP_PHONE_RATE_LIMIT'||e?.code==='OTP_COOLDOWN'){
      setErr(t(otpRetryMessage(e?.retryAfter)));
    } else setErr(e?.message||t('Something went wrong'));
  };

  const send=async()=>{
    if(!normalized){ setErr(t('Enter a valid Nigerian phone number, for example 0803 123 4567.')); return; }
    setBusy(true); setErr(''); setNotice('');
    try{
      await api('/api/auth/phone/send-otp',{method:'POST',auth:false,body:{phone:normalized}});
      setSent(true); setDigits(['','','','','','']);
      setNotice(t('Code sent by SMS. Enter the 6-digit code below.'));
      setTimeout(()=>boxes.current[0]?.focus(),50);
    }catch(e:any){ fail(e); }
    setBusy(false);
  };

  const verify=async()=>{
    if(!normalized||code.length!==6) return;
    setBusy(true); setErr('');
    try{
      const d=await api('/api/auth/phone/verify-otp',{method:'POST',auth:false,body:{phone:normalized,code}});
      const token=d?.customToken||d?.data?.customToken;
      if(!token) throw new Error(t('Sign-in could not be completed. Please request a new code.'));
      await A.customToken(token);
      // Save the name on first sign-up; never downgrades an artisan/admin.
      const clean=name.trim();
      if(clean){
        const [first,...rest]=clean.split(/\s+/);
        try{ await api('/api/auth/register/client',{method:'POST',body:{first_name:first,last_name:rest.join(' ')}}); }catch{}
      }
      await A.refresh();
      router.replace(artisanIntent?'/artisan-register':'/(tabs)');
    }catch(e:any){ fail(e); }
    setBusy(false);
  };

  const setDigit=(i:number,v:string)=>{
    const clean=v.replace(/\D/g,'');
    if(clean.length>1){ // paste of the full code
      const next=clean.slice(0,6).split('');
      while(next.length<6) next.push('');
      setDigits(next);
      boxes.current[Math.min(5,clean.length)]?.focus();
      return;
    }
    const next=[...digits]; next[i]=clean; setDigits(next);
    if(clean&&i<5) boxes.current[i+1]?.focus();
  };

  return <ScrollView style={s.screen} contentContainerStyle={[s.pad,{paddingTop:48}]}>
    <Image source={require('../assets/logo-light.png')} style={{width:150,height:110,alignSelf:'center'}} resizeMode="contain"/>
    <Text style={[s.h1,{textAlign:'center'}]}>{t(artisanIntent?'Join as an artisan':'Welcome to Artiva')}</Text>
    <Text style={[s.sub,{textAlign:'center'}]}>{t('verified, fast protected')}</Text>
    <View style={[s.card,{backgroundColor:C.tealSoft,borderColor:C.teal}]}>
      <View style={s.row}><Ionicons name="phone-portrait-outline" size={20} color={C.tealDark}/>
      <Text style={{fontWeight:'700',color:C.tealDark,flex:1}}>{t('Sign in with your phone number')}</Text></View>
      <Text style={s.sub}>{t('We text you a 6-digit code. No password needed. Limit: 3 codes per number per hour.')}</Text>
    </View>
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    {notice?<Text style={{color:C.green,fontWeight:'600'}}>{notice}</Text>:null}
    {phoneOn===false?<View style={s.card}>
      <Text style={s.h2}>{t('Phone sign-in is unavailable right now')}</Text>
      <Text style={s.sub}>{t('SMS verification is temporarily off. Please try again later, or browse as guest.')}</Text>
    </View>:<>
      {!sent?<View style={{gap:12}}>
        <Field label="Full name (optional)" value={name} onChangeText={setName} placeholder="Your name" autoCapitalize="words"/>
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+234 803 123 4567"/>
        <Btn disabled={busy||!phone.trim()} title={busy?'Sending code...':'Send code'} onPress={send}/>
      </View>:<View style={{gap:12}}>
        <Text style={s.label}>{t('Verify phone')}</Text>
        <Text style={s.sub}>{t('Enter the 6-digit code sent to')} {normalized}</Text>
        <View style={{flexDirection:'row',gap:8,justifyContent:'space-between'}}>
          {digits.map((d,i)=><TextInput key={i} ref={(r:any)=>{boxes.current[i]=r;}} value={d}
            onChangeText={(v:string)=>setDigit(i,v)}
            onKeyPress={(e:any)=>{ if(e.nativeEvent.key==='Backspace'&&!digits[i]&&i>0) boxes.current[i-1]?.focus(); }}
            keyboardType="number-pad" maxLength={6} textContentType="oneTimeCode" autoComplete="sms-otp"
            style={{flex:1,height:56,borderWidth:1.5,borderColor:d?C.teal:C.line,borderRadius:12,textAlign:'center',fontSize:22,fontWeight:'800',color:C.ink,backgroundColor:'#fff'}}/>)}
        </View>
        <Btn disabled={busy||code.length!==6} title={busy?'Verifying...':'Verify'} onPress={verify}/>
        <Pressable disabled={busy} onPress={send}><Text style={{color:C.teal,textAlign:'center',fontWeight:'700'}}>{t('Resend code')}</Text></Pressable>
        <Pressable disabled={busy} onPress={()=>{setSent(false);setErr('');setNotice('');}}><Text style={{color:C.muted,textAlign:'center'}}>{t('Use a different number')}</Text></Pressable>
      </View>}
    </>}
    <View style={[s.row,{justifyContent:'center',gap:16}]}>
      <View style={s.row}><Ionicons name="shield-checkmark-outline" size={16} color={C.teal}/><Text style={s.sub}>{t('Secure Payments')}</Text></View>
      <View style={s.row}><Ionicons name="lock-closed-outline" size={16} color={C.teal}/><Text style={s.sub}>{t('Data Protected')}</Text></View>
    </View>
    <Pressable onPress={()=>router.replace('/(tabs)')}><Text style={{color:C.muted,textAlign:'center'}}>{t('Browse as guest')}</Text></Pressable>
  </ScrollView>;
}
