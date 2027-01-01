import React,{useState} from 'react';
import {Text,FlatList,View,RefreshControl} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {asList} from '../lib/theme';
import {C} from '../lib/theme';
import {s,Page,Async,Empty,ItemCard,Btn,useApi} from './ui';
import {ArtisanCard,ServiceCard,AcademyCard,HelpCard,TicketCard} from './cards';
import {t} from '../lib/i18n';
const KIND:any={artisan:ArtisanCard,service:ServiceCard,academy:AcademyCard,help:HelpCard,ticket:TicketCard};
const PAGE_SIZE=20;
// Virtualized list (Batch 11): FlatList windowing plus client paging so
// long lists never mount hundreds of cards at once on low-end phones.
export function ListScreen({title,path,empty,emptySub,href,children,kind}:any){
  const router=useRouter(); const st=useApi(path);
  const [shown,setShown]=useState(PAGE_SIZE);
  const raw=st.data?.data||st.data;
  const list=asList(raw?.modules||raw?.favorites||raw?.artisans||raw?.articles||raw?.tickets||raw);
  const Card=KIND[kind]||ItemCard;
  if(st.loading||st.err||!list.length){
    return <Page state={st}><Stack.Screen options={{title:t(title)}}/>{children}
      <Async state={st}><Empty title={empty||t('Nothing here yet')} sub={emptySub}/></Async></Page>;
  }
  return <FlatList
    style={s.screen} contentContainerStyle={s.pad}
    data={list.slice(0,shown)}
    keyExtractor={(x:any,i:number)=>String(x.id||x.uid||x.code||x.slug||i)}
    initialNumToRender={10} maxToRenderPerBatch={10} windowSize={7} removeClippedSubviews
    refreshControl={<RefreshControl refreshing={false} onRefresh={st.reload}/>}
    ListHeaderComponent={<View style={{gap:12}}><Stack.Screen options={{title:t(title)}}/>{children}</View>}
    renderItem={({item:x}:any)=><Card item={x} onPress={href?()=>router.push({pathname:href,params:{id:x.slug||x.id||x.uid}}):undefined}/>}
    ListFooterComponent={shown<list.length
      ? <Btn ghost title={`Show more (${list.length-shown} left)`} onPress={()=>setShown(shown+PAGE_SIZE)}/>
      : undefined}
  />;
}
export function DetailScreen({title,path,children}:any){
  const st=useApi(path); const d=st.data?.data||st.data||{};
  return <Page state={st}><Stack.Screen options={{title:t(title)}}/>
    <Async state={st}><>{Object.entries(d).filter(([k,v])=>['string','number','boolean'].includes(typeof v)&&!['id','uid'].includes(k)).slice(0,25).map(([k,v]:any)=>
      <Text key={k} style={s.sub}><Text style={{fontWeight:'700',color:C.ink}}>{k}: </Text>{String(v)}</Text>)}{children}</></Async>
  </Page>;
}
