import React,{useState} from 'react';
import {Text,FlatList,View,RefreshControl} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {asList} from '../lib/theme';
import {C,F} from '../lib/theme';
import {s,Page,Async,Empty,ItemCard,Btn,useApi,PremiumCard,SectionHead} from './ui';
import {ArtisanCard,CoverArtisanCard,ServiceCard,AcademyCard,HelpCard,TicketCard} from './cards';
import {t} from '../lib/i18n';
// kind: artisan | cover (CoverArtisanCard) | service | academy | help | ticket
const KIND:any={artisan:ArtisanCard,cover:CoverArtisanCard,service:ServiceCard,academy:AcademyCard,help:HelpCard,ticket:TicketCard};
const PAGE_SIZE=20;
// Virtualized list (Batch 11): FlatList windowing plus client paging so
// long lists never mount hundreds of cards at once on low-end phones.
// Part A: richer ground, optional eyebrow/sub section head above the list
// (children still render first, e.g. a HeroPanel from Part B screens).
export function ListScreen({title,path,empty,emptySub,href,children,kind,eyebrow,sub}:any){
  const router=useRouter(); const st=useApi(path);
  const [shown,setShown]=useState(PAGE_SIZE);
  const raw=st.data?.data||st.data;
  const list=asList(raw?.modules||raw?.favorites||raw?.artisans||raw?.articles||raw?.tickets||raw);
  const Card=KIND[kind]||ItemCard;
  if(st.loading||st.err||!list.length){
    return <Page state={st}><Stack.Screen options={{title:t(title)}}/>{children}
      {(eyebrow||sub)?<SectionHead eyebrow={eyebrow} title={title} sub={sub}/>:null}
      <Async state={st}><Empty title={empty||t('Nothing here yet')} sub={emptySub}/></Async></Page>;
  }
  return <View style={s.screen}>
    <View pointerEvents="none" style={{position:'absolute',width:280,height:280,borderRadius:140,backgroundColor:C.tealMist,right:-130,top:-170}}/>
    <View pointerEvents="none" style={{position:'absolute',width:130,height:130,borderRadius:65,backgroundColor:C.yellowMist,left:-70,top:-60}}/>
    <FlatList
      style={{flex:1,backgroundColor:'transparent'}} contentContainerStyle={s.pad}
      data={list.slice(0,shown)}
      keyExtractor={(x:any,i:number)=>String(x.id||x.uid||x.code||x.slug||i)}
      initialNumToRender={10} maxToRenderPerBatch={10} windowSize={7} removeClippedSubviews
      refreshControl={<RefreshControl refreshing={false} onRefresh={st.reload} tintColor={C.teal} colors={[C.teal]}/>}
      ListHeaderComponent={<View style={{gap:14}}><Stack.Screen options={{title:t(title)}}/>{children}
        {(eyebrow||sub)?<SectionHead eyebrow={eyebrow} title={title} sub={sub}/>:null}</View>}
      renderItem={({item:x}:any)=><Card item={x} onPress={href?()=>router.push({pathname:href,params:{id:x.slug||x.id||x.uid}}):undefined}/>}
      ListFooterComponent={shown<list.length
        ? <Btn variant="yellow" icon="chevron-down" title={`Show more (${list.length-shown} left)`} onPress={()=>setShown(shown+PAGE_SIZE)}/>
        : undefined}
    />
  </View>;
}
const prettyKey=(k:string)=>k.replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
export function DetailScreen({title,path,children}:any){
  const st=useApi(path); const d=st.data?.data||st.data||{};
  const rows=Object.entries(d).filter(([k,v])=>['string','number','boolean'].includes(typeof v)&&!['id','uid'].includes(k)).slice(0,25);
  return <Page state={st}><Stack.Screen options={{title:t(title)}}/>
    <Async state={st}><>
      {rows.length?<PremiumCard accent="yellow" style={{gap:0,paddingVertical:8}}>
        {rows.map(([k,v]:any,i:number)=>
          <View key={k} style={{flexDirection:'row',gap:12,paddingVertical:11,borderBottomWidth:i<rows.length-1?1:0,borderBottomColor:C.lineSoft}}>
            <Text style={{width:'38%',fontFamily:F.bold,fontWeight:'700',color:C.tealDark,fontSize:13}}>{prettyKey(k)}</Text>
            <Text style={{flex:1,fontFamily:F.body,color:C.ink,fontSize:14,lineHeight:20}}>{String(v)}</Text>
          </View>)}
      </PremiumCard>:null}
      {children}</></Async>
  </Page>;
}
