import React,{useEffect,useRef} from 'react';
import {View,Text,Animated,Image,StyleSheet} from 'react-native';
import {useRouter} from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {C} from '../src/lib/theme';
import {useAuth} from '../src/lib/auth';
import {t} from '../src/lib/i18n';
export default function Splash(){
  const router=useRouter(); const {user,loading}=useAuth();
  const scale=useRef(new Animated.Value(.6)).current; const fade=useRef(new Animated.Value(0)).current; const star=useRef(new Animated.Value(0)).current;
  useEffect(()=>{ Animated.sequence([
    Animated.parallel([Animated.spring(scale,{toValue:1,useNativeDriver:true,friction:5}),Animated.timing(fade,{toValue:1,duration:600,useNativeDriver:true})]),
    Animated.spring(star,{toValue:1,useNativeDriver:true,friction:4}),
  ]).start(); },[]);
  useEffect(()=>{ if(loading) return; const t=setTimeout(async()=>{
    const seen=await AsyncStorage.getItem('artiva_onboarding_seen_v1');
    router.replace(user||seen?'/(tabs)':'/onboarding');
  },1900); return ()=>clearTimeout(t); },[loading,user]);
  return <View style={st.wrap}>
    <Animated.View style={{opacity:fade,transform:[{scale}],alignItems:'center'}}>
      <Image source={require('../assets/logo-dark.png')} style={{width:240,height:240}} resizeMode="contain"/>
    </Animated.View>
    <Animated.Text style={[st.tag,{opacity:star}]}>{t('verified, fast protected')}</Animated.Text>
    <Text style={st.load}>{t('Loading your creative workspace...')}</Text>
  </View>;
}
const st=StyleSheet.create({wrap:{flex:1,backgroundColor:C.darker,alignItems:'center',justifyContent:'center',gap:14},tag:{color:'#fff',fontSize:18},load:{color:C.onDarkMuted,fontSize:13,marginTop:24}});
