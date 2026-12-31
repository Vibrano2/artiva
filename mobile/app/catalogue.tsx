import React from 'react';
import {Text} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {asList} from '../src/lib/theme';
import {s,Page,Async,Empty,useApi} from '../src/components/ui';
import {ServiceCard} from '../src/components/cards';
import {t} from '../src/lib/i18n';

export default function Catalogue(){
  const router=useRouter();
  const st=useApi('/api/catalogue');
  const own=useApi('/api/artisan-services?limit=50');
  const ownList=asList(own.data?.data?.services||own.data?.data||own.data);
  const list=asList(st.data?.data?.services||st.data?.data||st.data);
  return <Page state={st}><Stack.Screen options={{title:t('Fixed-Price Services')}}/>
    <Text style={s.sub}>{t('Upfront prices. Tap a service to see details, fees and booking.')}</Text>
    <Async state={st}>{list.length?list.map((x:any,i:number)=>
      <ServiceCard key={x.id||x.slug||i} item={x}
        onPress={()=>router.push({pathname:'/service',params:{id:x.slug||x.id}})}/>)
      :<Empty icon="pricetags-outline" title="No services listed yet" sub="Post a job and artisans will send sealed quotes."/>}</Async>
    {ownList.length?<>
      <Text style={s.h2}>{t('Artisan services')}</Text>
      <Text style={s.sub}>{t('Fixed-price services from verified artisans, approved by Artiva.')}</Text>
      {ownList.map((x:any,i:number)=>
        <ServiceCard key={x.id||i} item={x}
          onPress={()=>router.push({pathname:'/artisan-service',params:{id:x.id}})}/>)}
    </>:null}
  </Page>;
}
