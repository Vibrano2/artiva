import React,{useEffect,useRef,useState} from 'react';
import {View,Text,Pressable} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {StatusBar} from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import {AuthProvider,useAuth} from '../src/lib/auth';
import {registerForPushIfPermitted} from '../src/lib/push';
import {pushRoute} from '../src/lib/native';
import {I18nProvider} from '../src/lib/i18n';
import {Toast} from '../src/components/ui';
import {AppGateScreen} from '../src/components/app-gate';
import {C} from '../src/lib/theme';
import {reportCrash} from '../src/lib/telemetry';
import {t} from '../src/lib/i18n';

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
    const sub=Notifications.addNotificationResponseReceivedListener((response)=>{
      const route=pushRoute(response?.notification?.request?.content?.data);
      router.push(route as any);
    });
    const fg=Notifications.addNotificationReceivedListener((notification)=>{
      const c=notification?.request?.content;
      const msg=[c?.title,c?.body].filter(Boolean).join(': ');
      if(msg){ setToast(msg); setTimeout(()=>setToast(''),4000); }
    });
    // Cold start from a tapped push.
    Notifications.getLastNotificationResponseAsync().then((response)=>{
      if(response) router.push(pushRoute(response.notification.request.content.data) as any);
    }).catch(()=>{});
    return ()=>{ sub.remove(); fg.remove(); };
  },[router]);
  return <Toast message={toast} visible={!!toast}/>;
}

class ErrorBoundary extends React.Component<any,any>{
  state={failed:false};
  static getDerivedStateFromError(){ return {failed:true}; }
  componentDidCatch(error:any){ reportCrash(error,'root'); }
  render(){
    if(this.state.failed) return <View style={{flex:1,backgroundColor:C.bg,alignItems:'center',justifyContent:'center',padding:24,gap:14}}>
      <Text style={{fontSize:20,fontWeight:'800',color:C.ink}}>{t('Something went wrong')}</Text>
      <Text style={{color:C.muted,textAlign:'center'}}>{t('Your money and bookings are safe on the server. Restart the app, and check My Bookings before paying again.')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Try again')} onPress={()=>this.setState({failed:false})}
        style={{backgroundColor:C.teal,borderRadius:14,paddingVertical:14,paddingHorizontal:28,minHeight:50,justifyContent:'center'}}>
        <Text style={{color:'#fff',fontWeight:'700'}}>{t('Try again')}</Text></Pressable>
    </View>;
    return this.props.children;
  }
}
export default function Layout(){
  // I18nProvider inside AuthProvider: a language switch remounts the screen
  // tree (so plain t() re-renders everywhere) without resetting auth state.
  // PushRegistrar stays outside it so a switch never re-registers push.
  return <ErrorBoundary><AuthProvider><StatusBar style="dark"/><View style={{flex:1}}><PushRegistrar/><I18nProvider><AppGateScreen><Stack screenOptions={{headerStyle:{backgroundColor:'#fff'},headerTintColor:C.ink,headerTitleStyle:{fontWeight:'700'},contentStyle:{backgroundColor:C.bg}}}>
    <Stack.Screen name="index" options={{headerShown:false}}/>
    <Stack.Screen name="onboarding" options={{headerShown:false}}/>
    <Stack.Screen name="auth" options={{headerShown:false}}/>
    <Stack.Screen name="(tabs)" options={{headerShown:false}}/>
  </Stack></AppGateScreen></I18nProvider></View></AuthProvider></ErrorBoundary>;
}
