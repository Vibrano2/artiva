import React,{useState} from 'react';
import {View,Text,Alert,Pressable} from 'react-native';
import {Stack,useLocalSearchParams,useRouter} from 'expo-router';
import {C,asList} from '../src/lib/theme';
import {s,Page,Async,Empty,Btn,Field,useApi,DemoBadge} from '../src/components/ui';
import {api,enc} from '../src/lib/api';
import {useAuth} from '../src/lib/auth';
import {t} from '../src/lib/i18n';

// Free pre-acceptance enquiry chat (Batch 11). No booking, no money,
// contact details blocked by the backend, rate limited.
export default function Enquiry(){
  const p=useLocalSearchParams<any>();
  const artisanId=String(p.artisanId||''); const threadId=String(p.id||'');
  const router=useRouter(); const {user}=useAuth();
  const list=useApi(!artisanId&&!threadId?'/api/enquiries':null);
  const thread=useApi(threadId?`/api/enquiries/thread/${enc(threadId)}`:null);
  const [text,setText]=useState(''); const [busy,setBusy]=useState(false);
  const enq=thread.data?.data?.enquiry||{};
  const messages=asList(enq.messages);
  const send=async()=>{
    if(!user){router.push('/auth');return;}
    setBusy(true);
    try{
      const r=threadId
        ? await api(`/api/enquiries/thread/${enc(threadId)}/messages`,{method:'POST',body:{text:text.trim()}})
        : await api(`/api/enquiries/${enc(artisanId)}/messages`,{method:'POST',body:{text:text.trim()}});
      setText('');
      const id=r.data?.enquiry?.id;
      if(!threadId&&id) router.replace({pathname:'/enquiry',params:{id}});
      else thread.reload();
    }catch(e:any){ Alert.alert(t('Could not send'),e.message); }
    setBusy(false);
  };
  if(!artisanId&&!threadId){
    const rows=asList(list.data?.data?.enquiries);
    return <Page state={list}><Stack.Screen options={{title:t('Enquiries')}}/>
      <Text style={s.sub}>{t('Free questions before booking. No payment is taken here.')}</Text>
      <Async state={list}>{rows.length?rows.map((e:any)=>
        <Pressable key={e.id} accessibilityRole="button" accessibilityLabel={String(e.artisan_name||t('Enquiry'))}
          onPress={()=>router.push({pathname:'/enquiry',params:{id:e.id}})} style={[s.card,{gap:4,minHeight:56}]}>
          <View style={s.row}><Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.ink,flex:1}}>{String(e.artisan_name||t('Artisan'))}</Text>
          {e.is_demo?<DemoBadge item={{is_demo:true}}/>:null}
          {e.unread>0?<View style={{backgroundColor:C.gold,borderRadius:999,minWidth:24,height:24,alignItems:'center',justifyContent:'center'}}><Text style={{fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800',color:C.ink}}>{e.unread}</Text></View>:null}</View>
          <Text style={s.sub} numberOfLines={2}>{String(e.last_message||'')}</Text>
          <Text style={s.sub}>{t(String(e.status||'open'))}</Text>
        </Pressable>)
        :<Empty icon="chatbubbles-outline" title="No enquiries yet" sub="Ask an artisan a free question from their profile before booking."/>}</Async>
    </Page>;
  }
  return <Page state={thread}><Stack.Screen options={{title:t('Enquiry')}}/>
    <View style={{backgroundColor:C.goldSoft,borderRadius:12,padding:12,gap:4}}>
      <Text style={{color:C.ink,fontFamily:'PlusJakartaSans-ExtraBold',fontWeight:'800'}}>{t('Free enquiry, before booking')}</Text>
      <Text style={{color:C.ink}}>{t('Ask about the work here. Phone numbers, email and links are blocked. Book and pay through Artiva so your money stays protected.')}</Text>
    </View>
    {threadId?<Async state={thread}><View style={{gap:8}}>
      {enq.is_demo?<DemoBadge item={{is_demo:true}}/>:null}
      {messages.length?messages.map((m:any)=>
        <View key={m.id} style={{alignSelf:m.mine?'flex-end':'flex-start',maxWidth:'85%',backgroundColor:m.mine?C.teal:C.card,borderWidth:1,borderColor:C.line,borderRadius:16,padding:12}}>
          <Text style={{color:m.mine?'#fff':C.ink}}>{String(m.text)}</Text>
        </View>)
        :<Empty icon="chatbubbles-outline" title="No messages yet"/>}
      {enq.status==='closed'?<Text style={s.sub}>{t('This enquiry is closed. Post a job to continue.')}</Text>:null}
    </View></Async>:null}
    {enq.status!=='closed'?<View style={[s.card,{gap:10}]}>
      <Field label="Your message" value={text} onChangeText={setText} multiline maxLength={1000}
        placeholder="Can you do this work, and what should I prepare?"/>
      <Btn disabled={busy||!text.trim()} title="Send enquiry" onPress={send}/>
      {threadId?<Btn ghost disabled={busy} title="Close enquiry" onPress={async()=>{
        setBusy(true);
        try{ await api(`/api/enquiries/thread/${enc(threadId)}/close`,{method:'POST',body:{}}); thread.reload(); }
        catch(e:any){ Alert.alert(t('Could not close'),e.message); }
        setBusy(false);
      }}/>:null}
    </View>:null}
    <Btn ghost title="Post a job instead" onPress={()=>router.push('/(tabs)/post')}/>
  </Page>;
}
