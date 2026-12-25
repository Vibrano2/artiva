import React,{useEffect,useState} from 'react';
import {View,Text,Image,Pressable,Alert,ScrollView} from 'react-native';
import {useRouter,useLocalSearchParams} from 'expo-router';
import {Linking} from 'react-native';
import {C} from '../src/lib/theme';
import {Btn,Field,s,Chips} from '../src/components/ui';
import {useAuth} from '../src/lib/auth';
import {api} from '../src/lib/api';
import {googleConfigured,useGoogleSignIn} from '../src/lib/google';
import {t} from '../src/lib/i18n';
// Only mounted when googleConfigured: the expo-auth-session Google hook
// throws without a platform client ID, so it must never mount unconfigured.
function GoogleButton({busy,setBusy,setErr,onDone}:{busy:boolean;setBusy:(b:boolean)=>void;setErr:(e:string)=>void;onDone:()=>void}){
  const A=useAuth();
  const {ready,promptAsync}=useGoogleSignIn({
    onIdToken:async(idToken)=>{ try{ await A.signInWithGoogleIdToken(idToken); onDone(); }
      catch(e:any){ setBusy(false); setErr(e?.code==='auth/account-exists-with-different-credential'?t('This email already has an account with a different sign-in method. Log in with email instead.'):(e?.message||t('Google sign-in failed. Please try again.'))); } },
    onError:(m)=>{ setBusy(false); setErr(m); },
    onCancel:()=>setBusy(false),
  });
  return <Btn ghost disabled={busy||!ready} title={busy?'Connecting to Google...':'Continue with Google'} onPress={()=>{ setErr(''); setBusy(true); promptAsync().catch((e:any)=>{ setBusy(false); setErr(e?.message||t('Google sign-in failed. Please try again.')); }); }}/>;
}
export default function Auth(){
  const router=useRouter(); const p=useLocalSearchParams<any>();
  const [mode,setMode]=useState(p.mode==='signup'||p.mode==='artisan'?'Sign up':'Log in');
  const [method,setMethod]=useState(p.mode==='phone'?'Phone':'Email');
  const [name,setName]=useState(''); const [email,setEmail]=useState(''); const [pass,setPass]=useState('');
  const [phone,setPhone]=useState(''); const [code,setCode]=useState(''); const [sent,setSent]=useState(false);
  const [phoneOn,setPhoneOn]=useState<boolean|null>(null); const [busy,setBusy]=useState(false); const [err,setErr]=useState(''); const [googleBusy,setGoogleBusy]=useState(false);
  const A=useAuth();
  useEffect(()=>{ api('/api/auth/phone/status',{auth:false}).then(d=>setPhoneOn(!!d.enabled)).catch(()=>setPhoneOn(false)); },[]);
  const go=async(fn:()=>Promise<any>)=>{ setBusy(true); setErr(''); try{ await fn(); router.replace('/(tabs)'); }catch(e:any){ setErr(e.message||t('Something went wrong')); } setBusy(false); };
  return <ScrollView style={s.screen} contentContainerStyle={[s.pad,{paddingTop:48}]}>
    <Image source={require('../assets/logo-light.png')} style={{width:150,height:110,alignSelf:'center'}} resizeMode="contain"/>
    <Text style={[s.h1,{textAlign:'center'}]}>{t(mode==='Sign up'?'Create Account':'Welcome Back')}</Text>
    <Text style={[s.sub,{textAlign:'center'}]}>{t('verified, fast protected')}</Text>
    {p.mode==='artisan'?<View style={s.badge}><Text style={{color:C.amber,fontWeight:'600'}}>{t('Artisan registration needs a verified phone number. It opens when SMS is switched on.')}</Text></View>:null}
    <Chips options={['Log in','Sign up']} value={mode} onChange={setMode}/>
    <Chips options={['Email','Phone']} value={method} onChange={setMethod}/>
    {err?<Text style={{color:C.danger}}>{err}</Text>:null}
    {method==='Email'?<View style={{gap:12}}>
      {mode==='Sign up'?<Field label="Full name" value={name} onChangeText={setName} placeholder="Your name"/>:null}
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@example.com"/>
      <Field label="Password" value={pass} onChangeText={setPass} secureTextEntry placeholder="Password"/>
      <Btn disabled={busy} title={busy?'Please wait...':mode} onPress={()=>go(()=>mode==='Sign up'?A.signUp(name,email,pass):A.signIn(email,pass))}/>
      <Pressable onPress={async()=>{ if(!email)return setErr(t('Enter your email first')); try{await A.reset(email);Alert.alert(t('Check your email'),t('Password reset link sent if the account exists.'));}catch(e:any){setErr(e.message);} }}><Text style={{color:C.teal,textAlign:'center',fontWeight:'600'}}>{t('Forgot password?')}</Text></Pressable>
      {googleConfigured
        ?<GoogleButton busy={googleBusy} setBusy={setGoogleBusy} setErr={setErr} onDone={()=>router.replace('/(tabs)')}/>
        :<><Btn ghost disabled title="Continue with Google (setup needed)"/>
          <Text style={[s.sub,{textAlign:'center',fontSize:12}]}>{t('Native Google sign-in is not configured in this build yet. Email works fully in the app, or use Google on the web:')}</Text>
          <Pressable onPress={()=>Linking.openURL('https://myartiva.app/login')}><Text style={{color:C.teal,textAlign:'center',fontWeight:'600'}}>{t('Google sign-in on myartiva.app')}</Text></Pressable></>}
    </View>:<View style={{gap:12}}>
      {phoneOn===false?<View style={s.card}><Text style={s.h2}>{t('Phone sign-in coming soon')}</Text><Text style={s.sub}>{t('SMS verification is not switched on yet. Use email for now.')}</Text></View>:<>
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+234..."/>
      {!sent?<Btn disabled={busy} title="Send code" onPress={()=>go(async()=>{ await api('/api/auth/phone/send-otp',{method:'POST',auth:false,body:{phone}}); setSent(true); throw new Error(t('Code sent. Enter it below.')); })}/>
      :<><Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" placeholder="000000"/>
      <Btn disabled={busy} title="Verify" onPress={()=>go(async()=>{ const d=await api('/api/auth/phone/verify-otp',{method:'POST',auth:false,body:{phone,code}}); if(d.customToken) await A.customToken(d.customToken); })}/></>}
      </>}
    </View>}
    <Pressable onPress={()=>router.replace('/(tabs)')}><Text style={{color:C.muted,textAlign:'center'}}>{t('Browse as guest')}</Text></Pressable>
  </ScrollView>;
}
