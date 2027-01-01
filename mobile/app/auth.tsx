import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Image,Pressable,ScrollView,TextInput} from 'react-native';
import {useRouter,useLocalSearchParams} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C,F} from '../src/lib/theme';
import {Btn,Field,s} from '../src/components/ui';
import {useAuth} from '../src/lib/auth';
import {api} from '../src/lib/api';
import {normalizePhoneNG,otpRetryMessage,isValidFullName,splitFullName} from '../src/lib/rules';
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
  const [nameTouched,setNameTouched]=useState(false);
  const boxes=useRef<any[]>([]);
  const A=useAuth();

  useEffect(()=>{ api('/api/auth/phone/status',{auth:false})
    .then(d=>setPhoneOn(!!(d?.enabled??d?.data?.enabled)))
    .catch(()=>setPhoneOn(null)); },[]);

  const normalized=normalizePhoneNG(phone);
  const nameValid=isValidFullName(name);
  const code=digits.join('');

  const fail=(e:any)=>{
    if(e?.status===429||e?.code==='OTP_PHONE_RATE_LIMIT'||e?.code==='OTP_COOLDOWN'){
      setErr(t(otpRetryMessage(e?.retryAfter)));
    } else setErr(e?.message||t('Something went wrong'));
  };

  const send=async()=>{
    if(!nameValid){ setNameTouched(true); setErr(t('Enter your full name, for example Adaeze Okafor.')); return; }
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
      // Name is compulsory at sign-up. The backend keeps an existing
      // returning user's saved name and only fills it when empty, and
      // never downgrades an artisan/admin.
      try{
        await api('/api/auth/register/client',{method:'POST',body:splitFullName(name)});
      }catch(e:any){
        // Do not block a returning user whose name is already saved if
        // the register call hiccups; a new account without a saved name
        // must not slip through nameless.
        const me=await api('/api/auth/me').catch(()=>null);
        const saved=(me?.user||me?.data||me)?.first_name;
        if(!saved) throw e;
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

  return <ScrollView style={{flex:1,backgroundColor:C.dark}} contentContainerStyle={{paddingBottom:36}} keyboardShouldPersistTaps="handled">
    <View style={{backgroundColor:C.dark,paddingTop:52,paddingHorizontal:24,paddingBottom:58,overflow:'hidden'}}>
      <View style={{position:'absolute',right:-54,top:-54,width:170,height:170,borderRadius:85,backgroundColor:C.darkSurface}}/>
      <View style={{position:'absolute',left:-34,bottom:18,width:92,height:92,borderRadius:46,backgroundColor:C.tealDeep}}/>
      <View style={{position:'absolute',right:28,top:118,width:12,height:12,borderRadius:6,backgroundColor:C.gold}}/>
      <Image source={require('../assets/logo-white.png')} accessibilityLabel={t('Artiva')} style={{width:216,height:205,alignSelf:'center'}} resizeMode="contain"/>
      <View style={{alignSelf:'center',backgroundColor:C.gold,borderRadius:999,paddingHorizontal:14,paddingVertical:6,marginTop:2}}>
        <Text style={{fontFamily:F.extra,fontWeight:'800',color:C.ink,fontSize:12,letterSpacing:1}}>{t('verified, fast protected').toUpperCase()}</Text>
      </View>
      <Text style={{fontFamily:F.heading,fontWeight:'800',color:'#fff',fontSize:30,lineHeight:36,textAlign:'center',marginTop:16}}>{t(artisanIntent?'Join as an artisan':'Sign in to Artiva')}</Text>
      <Text style={{fontFamily:F.body,color:C.onDarkMuted,fontSize:15,lineHeight:21,textAlign:'center',marginTop:8,paddingHorizontal:8}}>{t('Sealed quotes. Payment held until the job is done.')}</Text>
      <View style={{flexDirection:'row',justifyContent:'center',columnGap:18,rowGap:6,flexWrap:'wrap',marginTop:18}}>
        <View style={[s.row,{gap:6}]}><Ionicons name="shield-checkmark-outline" size={16} color={C.gold}/><Text style={{fontFamily:F.semi,fontWeight:'600',color:C.onDarkMuted,fontSize:13}}>{t('Secure Payments')}</Text></View>
        <View style={[s.row,{gap:6}]}><Ionicons name="lock-closed-outline" size={16} color={C.gold}/><Text style={{fontFamily:F.semi,fontWeight:'600',color:C.onDarkMuted,fontSize:13}}>{t('Data Protected')}</Text></View>
        <View style={[s.row,{gap:6}]}><Ionicons name="pricetag-outline" size={16} color={C.gold}/><Text style={{fontFamily:F.semi,fontWeight:'600',color:C.onDarkMuted,fontSize:13}}>{t('Sealed quotes')}</Text></View>
      </View>
    </View>
    <View style={{marginHorizontal:16,marginTop:-38,backgroundColor:C.card,borderRadius:28,padding:20,gap:14,borderWidth:1,borderColor:C.line,shadowColor:C.dark,shadowOpacity:0.18,shadowRadius:18,shadowOffset:{width:0,height:8},elevation:6}}>
    <View style={[s.card,{backgroundColor:C.tealSoft,borderColor:C.teal}]}>
      <View style={s.row}><Ionicons name="phone-portrait-outline" size={20} color={C.tealDark}/>
      <Text style={{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700',color:C.tealDark,flex:1}}>{t('Sign in with your phone number')}</Text></View>
      <Text style={s.sub}>{t('We text you a 6-digit code. No password needed.')}</Text>
    </View>
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    {notice?<Text style={{color:C.green,fontFamily:'PlusJakartaSans-SemiBold',fontWeight:'600'}}>{notice}</Text>:null}
    {phoneOn===false?<View style={s.card}>
      <Text style={s.h2}>{t('Phone sign-in is unavailable right now')}</Text>
      <Text style={s.sub}>{t('SMS verification is temporarily off. Please try again later, or browse as guest.')}</Text>
    </View>:<>
      {!sent?<View style={{gap:12}}>
        <View style={{gap:6}}>
          <Field label="Full name *" value={name} onChangeText={setName} onBlur={()=>setNameTouched(true)} placeholder="Your full name" autoCapitalize="words" autoComplete="name" textContentType="name"/>
          {nameTouched&&!nameValid?<Text style={{color:C.danger,fontSize:13}}>{t('Enter your full name, for example Adaeze Okafor.')}</Text>:null}
        </View>
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+234 803 123 4567"/>
        <Btn variant="yellow" disabled={busy||!nameValid||!normalized} title={busy?'Sending code...':'Send code'} onPress={send}/>
      </View>:<View style={{gap:12}}>
        <Text style={s.label}>{t('Verify phone')}</Text>
        <Text style={s.sub}>{t('Enter the 6-digit code sent to')} {normalized}</Text>
        <View style={{flexDirection:'row',gap:8,justifyContent:'space-between'}}>
          {digits.map((d,i)=><TextInput key={i} ref={(r:any)=>{boxes.current[i]=r;}} value={d}
            onChangeText={(v:string)=>setDigit(i,v)}
            onKeyPress={(e:any)=>{ if(e.nativeEvent.key==='Backspace'&&!digits[i]&&i>0) boxes.current[i-1]?.focus(); }}
            keyboardType="number-pad" maxLength={6} textContentType="oneTimeCode" autoComplete="sms-otp"
            style={{flex:1,height:56,borderWidth:1.5,borderColor:d?C.teal:C.line,borderRadius:14,textAlign:'center',fontSize:22,fontFamily:'Outfit-ExtraBold',fontWeight:'800',color:C.ink,backgroundColor:d?C.goldSoft:C.tealSoft}}/>)}
        </View>
        <Btn variant="yellow" disabled={busy||code.length!==6} title={busy?'Verifying...':'Verify'} onPress={verify}/>
        <Pressable disabled={busy} onPress={send}><Text style={{color:C.teal,textAlign:'center',fontFamily:'PlusJakartaSans-Bold',fontWeight:'700'}}>{t('Resend code')}</Text></Pressable>
        <Pressable disabled={busy} onPress={()=>{setSent(false);setErr('');setNotice('');}}><Text style={{color:C.muted,textAlign:'center'}}>{t('Use a different number')}</Text></Pressable>
      </View>}
    </>}
    <Pressable onPress={()=>router.replace('/(tabs)')} accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}}><Text style={{color:C.tealDark,fontFamily:F.bold,fontWeight:'700',textAlign:'center'}}>{t('Browse as guest')}</Text></Pressable>
    </View>
  </ScrollView>;
}
