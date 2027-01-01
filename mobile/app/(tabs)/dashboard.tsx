import React from 'react';
import {View,Text} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import ArtisanDashboard from '../../src/components/artisan-dashboard';
import {C,F} from '../../src/lib/theme';
import {t} from '../../src/lib/i18n';

// Screen shell only: the dashboard itself (real earnings, requests,
// verification and availability) lives in src/components/artisan-dashboard.
export default function Dashboard(){
  return <View style={{flex:1,backgroundColor:C.bg}}>
    <View style={{backgroundColor:C.dark,paddingTop:52,paddingHorizontal:20,paddingBottom:18,overflow:'hidden'}}>
      <View style={{position:'absolute',right:-44,top:-44,width:140,height:140,borderRadius:70,backgroundColor:C.darkSurface}}/>
      <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
        <View style={{width:46,height:46,borderRadius:14,backgroundColor:C.gold,alignItems:'center',justifyContent:'center'}}>
          <Ionicons name="speedometer-outline" size={23} color={C.ink}/>
        </View>
        <View style={{flex:1,gap:2}}>
          <Text style={{fontFamily:F.heading,fontWeight:'800',color:'#fff',fontSize:24}}>{t('Artisan dashboard')}</Text>
          <Text style={{fontFamily:F.body,color:C.onDarkMuted,fontSize:13,lineHeight:18}}>{t('Real earnings, requests and verification status.')}</Text>
        </View>
      </View>
    </View>
    <View style={{height:5,backgroundColor:C.gold}}/>
    <View style={{flex:1}}><ArtisanDashboard/></View>
  </View>;
}
