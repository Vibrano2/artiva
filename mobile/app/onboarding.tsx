import React,{useState} from 'react';
import {View,Text,Image,Pressable,StyleSheet,ScrollView} from 'react-native';
import {useRouter} from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {Ionicons} from '@expo/vector-icons';
import {C,F} from '../src/lib/theme';
import {Btn,s} from '../src/components/ui';
import {t} from '../src/lib/i18n';
const SLIDES=[
 {icon:'search-outline',title:'Find trusted artisans.',sub:'Get quality work done.',body:'Connect with tradespeople near you.'},
 {icon:'shield-checkmark-outline',title:'Seamless Work, Secure Payments',sub:'Fair Pricing · Secure Payments · Escrow Protection',body:'Agree on the job, pay securely through Artiva escrow, release when done.'},
 {icon:'rocket-outline',title:'Ready to get started?',sub:'Choose an option below to continue.',body:'Your satisfaction and safety are our top priority.'},
];
export default function Onboarding(){
  const router=useRouter(); const [i,setI]=useState(0);
  const done=async(path:string)=>{ await AsyncStorage.setItem('artiva_onboarding_seen_v1','1'); router.replace(path as any); };
  const sl=SLIDES[i];
  return <View style={st.wrap}>
    <View style={st.hero}>
      <View style={st.circleBig}/>
      <View style={st.circleSmall}/>
      <View style={st.dot}/>
      <Pressable onPress={()=>done('/(tabs)')} accessibilityRole="button" accessibilityLabel={t('Skip')}
        style={{alignSelf:'flex-end',minHeight:44,justifyContent:'center',paddingHorizontal:8}}>
        <Text style={{color:C.onDarkMuted,fontFamily:F.semi,fontWeight:'600'}}>{t('Skip')}</Text>
      </Pressable>
      <Image source={require('../assets/logo-white.png')} accessibilityLabel={t('Artiva')} style={{width:216,height:205,alignSelf:'center'}} resizeMode="contain"/>
      <View style={{alignSelf:'center',backgroundColor:C.gold,borderRadius:999,paddingHorizontal:14,paddingVertical:6,marginTop:14}}>
        <Text style={{fontFamily:F.extra,fontWeight:'800',color:C.ink,fontSize:12,letterSpacing:1}}>{t('verified, fast protected').toUpperCase()}</Text>
      </View>
    </View>
    <ScrollView style={st.sheet} contentContainerStyle={st.sheetPad} showsVerticalScrollIndicator={false}>
      <View style={{width:56,height:56,borderRadius:18,backgroundColor:C.goldSoft,alignItems:'center',justifyContent:'center',alignSelf:'center'}}>
        <Ionicons name={sl.icon as any} size={27} color={C.tealDeep}/>
      </View>
      <Text style={st.h}>{t(sl.title)}</Text>
      <Text style={st.sub}>{t(sl.sub)}</Text>
      <Text style={[st.sub,{fontSize:14}]}>{t(sl.body)}</Text>
      <View style={{flexDirection:'row',gap:6,justifyContent:'center',marginVertical:18}}>
        {SLIDES.map((_,k)=><Pressable key={k} onPress={()=>setI(k)} accessibilityRole="button"
          accessibilityLabel={String(k+1)}
          style={{height:8,width:k===i?26:8,borderRadius:4,backgroundColor:k===i?C.gold:C.line}}/>)}
      </View>
      {i<2?<Btn variant="yellow" title="Next" onPress={()=>setI(i+1)}/>:<View style={{gap:10}}>
        <Btn variant="yellow" title="Get Started" onPress={()=>done('/auth?mode=signup')}/>
        <Pressable onPress={()=>done('/auth?mode=artisan')} accessibilityRole="button"
          style={[s.ghost,{borderColor:C.teal}]}>
          <Text style={{color:C.tealDark,fontFamily:F.bold,fontWeight:'700'}}>{t("I'm an Artisan")}</Text>
        </Pressable>
        <Pressable onPress={()=>done('/auth?mode=phone')} accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}}>
          <Text style={{color:C.tealDark,textAlign:'center',fontFamily:F.semi,fontWeight:'600'}}>{t('Continue with phone')}</Text>
        </Pressable>
        <Pressable onPress={()=>done('/auth')} accessibilityRole="button" style={{minHeight:44,justifyContent:'center'}}>
          <Text style={{color:C.muted,textAlign:'center'}}>{t('Already have an account?')} <Text style={{color:C.teal,fontFamily:F.bold,fontWeight:'700'}}>{t('Log in')}</Text></Text>
        </Pressable>
      </View>}
    </ScrollView>
  </View>;
}
const st=StyleSheet.create({
  wrap:{flex:1,backgroundColor:C.dark},
  hero:{backgroundColor:C.dark,paddingTop:48,paddingHorizontal:24,paddingBottom:52,overflow:'hidden'},
  circleBig:{position:'absolute',right:-58,top:-58,width:176,height:176,borderRadius:88,backgroundColor:C.darkSurface},
  circleSmall:{position:'absolute',left:-36,bottom:16,width:96,height:96,borderRadius:48,backgroundColor:C.tealDeep},
  dot:{position:'absolute',right:30,top:112,width:12,height:12,borderRadius:6,backgroundColor:C.gold},
  sheet:{flex:1,marginTop:-34,backgroundColor:C.card,borderTopLeftRadius:32,borderTopRightRadius:32},
  sheetPad:{padding:24,paddingTop:28,gap:10,paddingBottom:36},
  h:{color:C.ink,fontSize:28,lineHeight:34,fontFamily:F.heading,fontWeight:'800',textAlign:'center',marginTop:8},
  sub:{color:C.muted,textAlign:'center',fontSize:16,lineHeight:22,fontFamily:F.body},
});
