import React,{useState} from 'react';
import {View,Text} from 'react-native';
import {useRouter,useLocalSearchParams} from 'expo-router';
import {TRADES,asList} from '../../src/lib/theme';
import {s,Page,Async,Empty,useApi,Field,Chips} from '../../src/components/ui';
import {ArtisanCard} from '../../src/components/cards';
import {t} from '../../src/lib/i18n';
export default function Search(){
  const router=useRouter(); const p=useLocalSearchParams<any>();
  const [q,setQ]=useState(''); const [trade,setTrade]=useState(p.trade||'All'); const [sort,setSort]=useState('Top Rated');
  const params=new URLSearchParams(); if(q)params.set('search',q); if(trade!=='All')params.set('trade',trade);
  params.set('sort',sort==='Top Rated'?'rating':sort==='Budget'?'price':'newest');
  const st=useApi('/api/artisans?'+params.toString());
  const list=asList(st.data);
  return <Page state={st}>
    <Text style={[s.h1,{marginTop:24}]}>{t('Search Services')}</Text>
    <Field value={q} onChangeText={setQ} placeholder="Search for a service, e.g. Plumber"/>
    <Text style={s.h2}>{t('Categories')}</Text>
    <Chips options={['All',...TRADES]} value={trade} onChange={setTrade}/>
    <Chips options={['Top Rated','Nearest','Budget']} value={sort} onChange={setSort}/>
    <Text style={s.h2}>{t('Search Results')}</Text>
    <Async state={st}>{list.length?list.map((a:any,i:number)=><ArtisanCard key={a.uid||a.id||i} item={a} onPress={()=>router.push({pathname:'/artisan',params:{id:a.uid||a.id}})}/>)
      :<Empty title="No artisans found" sub="Try another trade or post a job and artisans will quote."/>}</Async>
  </Page>;
}
