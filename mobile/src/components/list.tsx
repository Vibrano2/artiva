import React from 'react';
import {Text} from 'react-native';
import {Stack,useRouter} from 'expo-router';
import {asList} from '../lib/theme';
import {s,Page,Async,Empty,ItemCard,useApi} from './ui';
import {t} from '../lib/i18n';
export function ListScreen({title,path,empty,emptySub,href,children}:any){
  const router=useRouter(); const st=useApi(path); const list=asList(st.data?.data||st.data);
  return <Page state={st}><Stack.Screen options={{title:t(title)}}/>
    {children}
    <Async state={st}>{list.length?list.map((x:any,i:number)=><ItemCard key={x.id||x.uid||x.code||i} item={x} onPress={href?()=>router.push({pathname:href,params:{id:x.id||x.uid||x.slug}}):undefined}/>)
      :<Empty title={empty||'Nothing here yet'} sub={emptySub}/>}</Async>
  </Page>;
}
export function DetailScreen({title,path,children}:any){
  const st=useApi(path); const d=st.data?.data||st.data||{};
  return <Page state={st}><Stack.Screen options={{title:t(title)}}/>
    <Async state={st}><>{Object.entries(d).filter(([k,v])=>['string','number','boolean'].includes(typeof v)&&!['id','uid'].includes(k)).slice(0,25).map(([k,v]:any)=>
      <Text key={k} style={s.sub}><Text style={{fontWeight:'700',color:'#0B1F24'}}>{k}: </Text>{String(v)}</Text>)}{children}</></Async>
  </Page>;
}
