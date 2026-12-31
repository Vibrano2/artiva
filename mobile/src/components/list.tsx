import React from 'react';
import {Text} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {asList} from '../lib/theme';
import {C} from '../lib/theme';
import {s,Page,Async,Empty,ItemCard,useApi} from './ui';
import {ArtisanCard,ServiceCard,AcademyCard,HelpCard,TicketCard} from './cards';
import {t} from '../lib/i18n';
const KIND:any={artisan:ArtisanCard,service:ServiceCard,academy:AcademyCard,help:HelpCard,ticket:TicketCard};
export function ListScreen({title,path,empty,emptySub,href,children,kind}:any){
  const router=useRouter(); const st=useApi(path);
  const raw=st.data?.data||st.data;
  const list=asList(raw?.modules||raw?.favorites||raw?.artisans||raw?.articles||raw?.tickets||raw);
  const Card=KIND[kind]||ItemCard;
  return <Page state={st}><Stack.Screen options={{title:t(title)}}/>
    {children}
    <Async state={st}>{list.length?list.map((x:any,i:number)=><Card key={x.id||x.uid||x.code||x.slug||i} item={x} onPress={href?()=>router.push({pathname:href,params:{id:x.id||x.uid||x.slug}}):undefined}/>)
      :<Empty title={empty||t('Nothing here yet')} sub={emptySub}/>}</Async>
  </Page>;
}
export function DetailScreen({title,path,children}:any){
  const st=useApi(path); const d=st.data?.data||st.data||{};
  return <Page state={st}><Stack.Screen options={{title:t(title)}}/>
    <Async state={st}><>{Object.entries(d).filter(([k,v])=>['string','number','boolean'].includes(typeof v)&&!['id','uid'].includes(k)).slice(0,25).map(([k,v]:any)=>
      <Text key={k} style={s.sub}><Text style={{fontWeight:'700',color:C.ink}}>{k}: </Text>{String(v)}</Text>)}{children}</></Async>
  </Page>;
}
