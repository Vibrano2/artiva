import React,{useState} from 'react';
import {View,Text} from 'react-native';
import {useRouter,useLocalSearchParams} from 'expo-router';
import {TRADES,asList} from '../../src/lib/theme';
import {s,Page,Async,Empty,useApi,Field,Chips,Btn} from '../../src/components/ui';
import {ArtisanCard} from '../../src/components/cards';
import {useAuth} from '../../src/lib/auth';
import {api} from '../../src/lib/api';
import {t} from '../../src/lib/i18n';
const SORTS:Record<string,string>={'Recommended':'recommended','Top Rated':'rating','Most jobs done':'completed','Budget':'price_low','Newest':'newest'};
export default function Search(){
  const router=useRouter(); const p=useLocalSearchParams<any>(); const {user}=useAuth();
  const [q,setQ]=useState(''); const [trade,setTrade]=useState(p.trade||'All');
  const [sort,setSort]=useState('Recommended'); const [available,setAvailable]=useState('All');
  const [verified,setVerified]=useState('All'); const [location,setLocation]=useState('');
  const params=new URLSearchParams();
  if(q.trim())params.set('search',q.trim());
  if(trade!=='All')params.set('trade',trade);
  if(available==='Available now')params.set('available','true');
  if(verified==='Verified only')params.set('verified_only','true');
  if(location.trim())params.set('location',location.trim());
  params.set('sort',SORTS[sort]||'recommended');
  const st=useApi('/api/artisans?'+params.toString());
  const recent=useApi(user?'/api/clients/me/recently-viewed':null);
  const list=asList(st.data?.data?.artisans||st.data);
  const recentList=asList(recent.data?.data?.artisans||recent.data);
  const open=(a:any)=>router.push({pathname:'/artisan',params:{id:a.uid||a.id}});
  const clearFilters=()=>{setQ('');setTrade('All');setSort('Recommended');setAvailable('All');setVerified('All');setLocation('');};
  return <Page state={st}>
    <Text style={[s.h1,{marginTop:24}]}>{t('Search Services')}</Text>
    <Field value={q} onChangeText={setQ} placeholder="Search for a service, e.g. Plumber"/>
    <Field label="Area or city (optional)" value={location} onChangeText={setLocation} placeholder="For example Life Camp"/>
    <Text style={s.h2}>{t('Categories')}</Text>
    <Chips options={['All',...TRADES]} value={trade} onChange={setTrade}/>
    <Text style={s.h2}>{t('Filters')}</Text>
    <Chips options={['All','Available now']} value={available} onChange={setAvailable}/>
    <Chips options={['All','Verified only']} value={verified} onChange={setVerified}/>
    <Text style={s.sub}>{t('Verified only hides DEMO listings. DEMO listings are for testing and are never verified artisans.')}</Text>
    <Text style={s.h2}>{t('Sort by')}</Text>
    <Chips options={Object.keys(SORTS)} value={sort} onChange={setSort}/>
    <Text style={s.sub}>{t('Budget sorts by listed hourly rate. Artisans with no listed rate come last, never as free.')}</Text>
    <Btn ghost title="Clear filters" onPress={clearFilters}/>
    {user&&recentList.length?<>
      <View style={[s.row,{justifyContent:'space-between'}]}>
        <Text style={s.h2}>{t('Recently viewed')}</Text>
        <Btn ghost title="Clear" onPress={async()=>{try{await api('/api/clients/me/recently-viewed',{method:'DELETE'});recent.reload();}catch{}}}/>
      </View>
      {recentList.map((a:any,i:number)=><ArtisanCard key={'r'+(a.uid||a.id||i)} item={a} onPress={()=>open(a)}/>)}
    </>:null}
    <Text style={s.h2}>{t('Search Results')}</Text>
    <Async state={st}>{list.length?list.map((a:any,i:number)=><ArtisanCard key={a.uid||a.id||i} item={a} onPress={()=>open(a)}/>)
      :<Empty title="No artisans found" sub="Try another trade or post a job and artisans will quote."/>}</Async>
  </Page>;
}
