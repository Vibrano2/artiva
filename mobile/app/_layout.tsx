import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Pressable} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {StatusBar} from 'expo-status-bar';
import {AuthProvider,useAuth} from '../src/lib/auth';
import {registerForPushIfPermitted,notificationsModule} from '../src/lib/push';
import {pushRoute} from '../src/lib/native';
import {I18nProvider} from '../src/lib/i18n';
import {Toast} from '../src/components/ui';
import {AppGateScreen} from '../src/components/app-gate';
import {C,F} from '../src/lib/theme';
import {useFonts} from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import {reportCrash} from '../src/lib/telemetry';
import {t} from '../src/lib/i18n';
import {SPLASH_FADE_MS,splashHideDelayMs} from '../src/lib/splash';

// Hold the native splash from bundle start (owner, 2027-01-02: it
// showed and disappeared immediately). SplashGate below hides it once
// fonts and the auth/session bootstrap are ready, after a minimum
// calm hold, with a hard deadline so it can never hang. The fade is
// honoured on iOS; Android uses its platform exit.
const SPLASH_STARTED_AT=Date.now();
SplashScreen.preventAutoHideAsync().catch(()=>{});
try{ SplashScreen.setOptions({fade:true,duration:SPLASH_FADE_MS}); }catch{}

function SplashGate({fontsReady}:{fontsReady:boolean}){
  const {loading}=useAuth();
  const ready=fontsReady&&!loading;
  const hidden=useRef(false);
  useEffect(()=>{
    if(hidden.current) return;
    const delay=splashHideDelayMs({startedAt:SPLASH_STARTED_AT,now:Date.now(),ready});
    const id=setTimeout(()=>{
      if(hidden.current) return;
      hidden.current=true;
      // One frame so the routed screen has painted under the splash.
      requestAnimationFrame(()=>{ SplashScreen.hideAsync().catch(()=>{}); });
    },delay);
    return ()=>clearTimeout(id);
  },[ready]);
  return null;
}

/**
 * After sign-in, silently re-register this device for Expo push when
 * notification permission was already granted and the build carries an
 * EAS projectId (never prompts here; the explanation + prompt live on
 * the Notifications screen). A tapped push deep-links to the job, chat,
 * wallet or messages from its backend payload ({event, jobId, url});
 * unknown payloads land on the notifications list. A push received in
 * the foreground also shows an in-app toast. Sign-out unregistration
 * happens in the profile logout handler, while the token is still valid.
 */
function PushRegistrar(){
  const {user}=useAuth(); const router=useRouter();
  const registeredFor=useRef<string|null>(null);
  const [toast,setToast]=useState('');
  useEffect(()=>{
    if(!user){ registeredFor.current=null; return; }
    if(registeredFor.current===user.uid) return;
    registeredFor.current=user.uid;
    registerForPushIfPermitted();
  },[user]);
  useEffect(()=>{
    const Notifications=notificationsModule();
    if(!Notifications) return;
    let sub:any, fg:any;
    try {
    sub=Notifications.addNotificationResponseReceivedListener((response:any)=>{
      const route=pushRoute(response?.notification?.request?.content?.data);
      router.push(route as any);
    });
    fg=Notifications.addNotificationReceivedListener((notification:any)=>{
      const c=notification?.request?.content;
      const msg=[c?.title,c?.body].filter(Boolean).join(': ');
      if(msg){ setToast(msg); setTimeout(()=>setToast(''),4000); }
    });
    // Cold start from a tapped push.
    Notifications.getLastNotificationResponseAsync().then((response:any)=>{
      if(response) router.push(pushRoute(response.notification.request.content.data) as any);
    }).catch(()=>{});
    } catch { return; }
    return ()=>{ try{sub?.remove();}catch{} try{fg?.remove();}catch{} };
  },[router]);
  return <Toast message={toast} visible={!!toast}/>;
}

class ErrorBoundary extends React.Component<any,any>{
  state={failed:false};
  static getDerivedStateFromError(){ return {failed:true}; }
  componentDidCatch(error:any){ reportCrash(error,'root'); }
  render(){
    if(this.state.failed) return <View style={{flex:1,backgroundColor:C.bg,alignItems:'center',justifyContent:'center',padding:24,gap:14}}>
      <Text style={{fontSize:20,fontFamily:'Outfit-ExtraBold',fontWeight:'800',color:C.ink}}>{t('Something went wrong')}</Text>
      <Text style={{color:C.muted,textAlign:'center'}}>{t('Your money and bookings are safe on the server. Restart the app, and check My Bookings before paying again.')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Try again')} onPress={()=>this.setState({failed:false})}
        style={{backgroundColor:C.teal,borderRadius:14,paddingVertical:14,paddingHorizontal:28,minHeight:50,justifyContent:'center'}}>
        <Text style={{color:'#fff',fontFamily:'PlusJakartaSans-Bold',fontWeight:'700'}}>{t('Try again')}</Text></Pressable>
    </View>;
    return this.props.children;
  }
}
export default function Layout(){
  const [fontsLoaded]=useFonts({
    'Outfit-SemiBold':require('../assets/fonts/Outfit-SemiBold.ttf'),
    'Outfit-Bold':require('../assets/fonts/Outfit-Bold.ttf'),
    'Outfit-ExtraBold':require('../assets/fonts/Outfit-ExtraBold.ttf'),
    'PlusJakartaSans-Regular':require('../assets/fonts/PlusJakartaSans-Regular.ttf'),
    'PlusJakartaSans-Medium':require('../assets/fonts/PlusJakartaSans-Medium.ttf'),
    'PlusJakartaSans-SemiBold':require('../assets/fonts/PlusJakartaSans-SemiBold.ttf'),
    'PlusJakartaSans-Bold':require('../assets/fonts/PlusJakartaSans-Bold.ttf'),
    'PlusJakartaSans-ExtraBold':require('../assets/fonts/PlusJakartaSans-ExtraBold.ttf'),
  });
  const [fontWait,setFontWait]=useState(true);
  useEffect(()=>{ const id=setTimeout(()=>setFontWait(false),1500); return ()=>clearTimeout(id); },[]);
  // No blank-font gate screen: the tree mounts immediately so the auth
  // bootstrap starts at once, and the held native splash covers it
  // until fonts (or the 1.5s font timeout) and auth are ready.
  const fontsReady=fontsLoaded||!fontWait;

  // I18nProvider inside AuthProvider: a language switch remounts the screen
  // tree (so plain t() re-renders everywhere) without resetting auth state.
  // PushRegistrar stays outside it so a switch never re-registers push.
  return <ErrorBoundary><AuthProvider><StatusBar style="dark"/><View style={{flex:1}}><SplashGate fontsReady={fontsReady}/><PushRegistrar/><I18nProvider><AppGateScreen><Stack screenOptions={{headerStyle:{backgroundColor:'#fff'},headerTintColor:C.ink,headerTitleStyle:{fontFamily:'PlusJakartaSans-Bold',fontWeight:'700'},contentStyle:{backgroundColor:C.bg}}}>
    <Stack.Screen name="index" options={{headerShown:false}}/>
    <Stack.Screen name="onboarding" options={{headerShown:false}}/>
    <Stack.Screen name="auth" options={{headerShown:false}}/>
    <Stack.Screen name="(tabs)" options={{headerShown:false}}/>
  </Stack></AppGateScreen></I18nProvider></View></AuthProvider></ErrorBoundary>;
}
