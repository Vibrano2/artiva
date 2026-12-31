import React,{useState} from 'react';
import {View,Text,Image,Pressable,StyleSheet} from 'react-native';
import {useRouter} from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Ionicons} from '@expo/vector-icons';
import {C} from '../src/lib/theme';
import {Btn,s} from '../src/components/ui';
import {t} from '../src/lib/i18n';
const SLIDES=[
 {title:'Find trusted artisans.',sub:'Get quality work done.',body:'Connect with tradespeople near you. Demo listings are labelled DEMO.'},
 {title:'Seamless Work, Secure Payments',sub:'Fair Pricing · Secure Payments · Escrow Protection',body:'Agree on the job, pay securely through Artiva escrow, release when done.'},
 {title:'Ready to get started?',sub:'Choose an option below to continue.',body:'Your satisfaction and safety are our top priority.'},
];
export default function Onboarding(){
  const router=useRouter(); const [i,setI]=useState(0);
  const done=async(path:string)=>{ await AsyncStorage.setItem('artiva_onboarding_seen_v1','1'); router.replace(path as any); };
  const sl=SLIDES[i];
  return <View style={st.wrap}>
    <Pressable onPress={()=>done('/(tabs)')} style={{alignSelf:'flex-end'}}><Text style={{color:C.onDarkMuted,fontWeight:'600'}}>{t('Skip')}</Text></Pressable>
    <Image source={require('../assets/logo-dark.png')} style={{width:190,height:190,alignSelf:'center'}} resizeMode="contain"/>
    <Text style={st.tag}>{t('verified, fast protected')}</Text>
    <Text style={st.h}>{t(sl.title)}</Text><Text style={st.sub}>{t(sl.sub)}</Text><Text style={[st.sub,{fontSize:14}]}>{t(sl.body)}</Text>
    <View style={{flexDirection:'row',gap:6,justifyContent:'center',marginVertical:18}}>{SLIDES.map((_,k)=><Pressable key={k} onPress={()=>setI(k)} style={{height:8,width:k===i?26:8,borderRadius:4,backgroundColor:k===i?C.teal:C.line}}/>)}</View>
    {i<2?<Btn title="Next" onPress={()=>setI(i+1)}/>:<View style={{gap:10}}>
      <Btn title="Get Started" onPress={()=>done('/auth?mode=signup')}/>
      <Pressable onPress={()=>done('/auth?mode=artisan')} style={[s.ghost,{backgroundColor:'transparent',borderColor:C.gold}]}><Text style={{color:C.gold,fontWeight:'700'}}>{t("I'm an Artisan")}</Text></Pressable>
      <Pressable onPress={()=>done('/auth?mode=phone')}><Text style={{color:C.line,textAlign:'center',fontWeight:'600'}}>{t('Continue with phone')}</Text></Pressable>
      <Pressable onPress={()=>done('/auth')}><Text style={{color:C.muted,textAlign:'center'}}>{t('Already have an account?')} <Text style={{color:C.teal,fontWeight:'700'}}>{t('Log in')}</Text></Text></Pressable>
    </View>}
  </View>;
}
const st=StyleSheet.create({wrap:{flex:1,backgroundColor:C.dark,padding:24,paddingTop:56,gap:10},tag:{color:'#fff',textAlign:'center',fontSize:16},h:{color:'#fff',fontSize:28,fontWeight:'800',textAlign:'center',marginTop:12},sub:{color:C.onDarkMuted,textAlign:'center',fontSize:16,lineHeight:22}});
