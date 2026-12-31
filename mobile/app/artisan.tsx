import React,{useState} from 'react';
import {View,Text,Image,Alert} from 'react-native';
import {useRouter,useLocalSearchParams,Stack} from 'expo-router';
import {Ionicons} from '@expo/vector-icons';
import {C,asList,pick,naira} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,useApi,DemoBadge} from '../src/components/ui';
import {ServiceCard,ReviewCard} from '../src/components/cards';
import {isDemoItem,isVerifiedArtisan} from '../src/lib/rules';
import {api,enc} from '../src/lib/api';
import {t} from '../src/lib/i18n';
export default function Artisan(){
  const router=useRouter(); const {id}=useLocalSearchParams<any>(); const [fav,setFav]=useState(false);
  const st=useApi(id?`/api/artisans/${enc(id)}`:null);
  const rev=useApi(id?`/api/artisans/${enc(id)}/reviews`:null);
  const a=st.data?.artisan||st.data||{}; const reviews=asList(rev.data);
  return <Page state={st}><Stack.Screen options={{title:t('Artisan Profile')}}/>
    <Async state={st}><>
      <View style={[s.card,{alignItems:'center'}]}>
        {pick(a,['photoUrl','photo','avatarUrl'])?<Image source={{uri:String(pick(a,['photoUrl','photo','avatarUrl']))}} style={{width:84,height:84,borderRadius:42}}/>:null}
        <Text style={s.h1}>{String(pick(a,['name','displayName','fullName'],t('Artisan')))}</Text><DemoBadge item={a}/>{isDemoItem(a)?<Text style={{color:C.amber,fontWeight:'600'}}>{t('Demo listing for testing. Not a verified artisan.')}</Text>:null}
        <Text style={s.sub}>{String(pick(a,['trade','category'],'') )}{isVerifiedArtisan(a)?' · '+t('Verified'):''}</Text>
        {a.rating?<Text style={{color:C.gold,fontWeight:'700'}}>★ {a.rating} ({a.reviewCount||reviews.length} {t('reviews')})</Text>:<Text style={s.sub}>{t('No ratings yet')}</Text>}
        {a.bio?<Text style={s.sub}>{String(a.bio)}</Text>:null}
      </View>
      <View style={s.row}><View style={{flex:1}}><Btn ghost title={fav?'♥ Favorited':'♡ Favorite'} onPress={async()=>{try{await api(`/api/favorites/${enc(id)}`,{method:fav?'DELETE':'POST',body:{}});setFav(!fav);}catch(e:any){Alert.alert(t('Sign in needed'),e.message);}}}/></View>
      <View style={{flex:1}}><Btn title="Hire / Request quote" onPress={()=>router.push('/(tabs)/post')}/></View></View>
      <Text style={s.h2}>{t('Services')}</Text>
      {asList(a.services).length?asList(a.services).map((x:any,i:number)=><ServiceCard key={i} item={typeof x==='string'?{title:x}:x} onPress={x&&typeof x==='object'&&(x.slug||x.id)?()=>router.push({pathname:'/service',params:{id:x.slug||x.id}}):undefined}/>):<Empty title="No listed services" sub="Post a job to request a quote."/>}
      <Text style={s.h2}>{t('Reviews & Ratings')}</Text>
      {reviews.length?reviews.map((r:any,i:number)=><ReviewCard key={i} item={r}/>):<Empty icon="star-outline" title="No reviews yet"/>}
    </></Async>
  </Page>;
}
