import React,{useCallback,useEffect,useState} from 'react';
import {View,Text,Pressable,TextInput,ScrollView,StyleSheet,RefreshControl,Image,Modal} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {C,pick,naira} from '../lib/theme';
import {isDemoItem,isVerifiedArtisan} from '../lib/rules';
import {statusLabel,statusTone,errorKind,Tone} from '../lib/cards';
import {api} from '../lib/api';
import {t} from '../lib/i18n';
export const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:C.bg}, pad:{padding:16,gap:12},
  h1:{fontSize:26,fontWeight:'800',color:C.ink}, h2:{fontSize:18,fontWeight:'700',color:C.ink},
  sub:{color:C.muted,fontSize:14,lineHeight:20}, card:{backgroundColor:C.card,borderRadius:16,padding:16,borderWidth:1,borderColor:C.line,gap:6},
  btn:{backgroundColor:C.teal,borderRadius:14,paddingVertical:14,alignItems:'center',justifyContent:'center',minHeight:50},
  btnT:{color:'#fff',fontWeight:'700',fontSize:16}, ghost:{borderWidth:1.5,borderColor:C.teal,borderRadius:14,paddingVertical:13,alignItems:'center',justifyContent:'center',backgroundColor:'#fff',minHeight:50},
  ghostT:{color:C.tealDark,fontWeight:'700',fontSize:15},
  input:{backgroundColor:'#fff',borderWidth:1,borderColor:C.line,borderRadius:12,paddingHorizontal:14,paddingVertical:12,fontSize:15,color:C.ink,minHeight:50},
  label:{fontWeight:'600',color:C.ink,fontSize:13}, chip:{backgroundColor:C.tealSoft,borderRadius:999,paddingHorizontal:14,paddingVertical:10,minHeight:44,justifyContent:'center'},
  chipOn:{backgroundColor:C.teal}, row:{flexDirection:'row',alignItems:'center',gap:10},
  badge:{backgroundColor:C.tealSoft,borderRadius:8,paddingHorizontal:8,paddingVertical:3,alignSelf:'flex-start'},
});
export function Btn({title,onPress,ghost,disabled}:{title:string;onPress?:()=>void;ghost?:boolean;disabled?:boolean}){
  return <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button"
    accessibilityLabel={t(title)} accessibilityState={{disabled:!!disabled}}
    style={[ghost?s.ghost:s.btn,disabled&&{opacity:.45}]}><Text maxFontSizeMultiplier={1.6} style={ghost?s.ghostT:s.btnT}>{t(title)}</Text></Pressable>;
}
export function Field({label,placeholder,...p}:any){ return <View style={{gap:6}}>{label?<Text style={s.label}>{t(label)}</Text>:null}<TextInput accessibilityLabel={label?t(label):(placeholder?t(placeholder):undefined)} placeholderTextColor={C.muted} style={s.input} placeholder={placeholder?t(placeholder):placeholder} {...p}/></View>; }
export function Empty({icon='search-outline',title,sub}:any){ return <View style={[s.card,{alignItems:'center',paddingVertical:32}]}><Ionicons name={icon} size={40} color={C.teal}/><Text style={s.h2}>{t(title)}</Text>{sub?<Text style={[s.sub,{textAlign:'center'}]}>{t(sub)}</Text>:null}</View>; }
export function useApi(path:string|null,deps:any[]=[]){
  const [data,setData]=useState<any>(null); const [err,setErr]=useState<string>(''); const [errObj,setErrObj]=useState<any>(null); const [loading,setLoading]=useState(!!path);
  const load=useCallback(async()=>{ if(!path)return; setLoading(true); setErr(''); try{setData(await api(path));setErrObj(null);}catch(e:any){setErr(e.message||t('Could not load'));setErrObj(e);} setLoading(false); },[path,...deps]);
  useEffect(()=>{load();},[load]);
  return {data,err,errObj,loading,reload:load,setData};
}
export function SkeletonList({rows=4}:{rows?:number}){
  return <View accessibilityLabel={t('Loading')} style={{gap:12}}>{Array.from({length:rows}).map((_,i)=>
    <View key={i} style={[s.card,{gap:10}]}>
      <View style={{height:16,width:'55%',borderRadius:8,backgroundColor:C.skeleton}}/>
      <View style={{height:12,width:'85%',borderRadius:6,backgroundColor:C.skeleton}}/>
      <View style={{height:12,width:'40%',borderRadius:6,backgroundColor:C.skeleton}}/>
    </View>)}</View>;
}
export function Async({state,children}:any){
  if(state.loading && !state.data) return <SkeletonList/>;
  if(state.err && !state.data){
    const kind=errorKind(state.errObj||state.err);
    const title=kind==='session'?'Session expired':kind==='offline'?'You appear to be offline':kind==='server'?'Service unavailable':'Could not load';
    const sub=kind==='session'?'Sign in again to continue.':kind==='offline'?'Check your connection, then retry.':String(state.err);
    return <View style={{gap:12}}><Empty icon={kind==='session'?'lock-closed-outline':'cloud-offline-outline'} title={title} sub={sub}/><Btn title="Retry" onPress={state.reload}/></View>;
  }
  return children;
}
const TONE_BG:Record<Tone,string>={teal:C.tealSoft,gold:C.goldSoft,green:'#DCFCE7',red:'#FEE2E2',muted:C.tealSoft};
const TONE_FG:Record<Tone,string>={teal:C.tealDeep,gold:C.ink,green:'#166534',red:C.danger,muted:C.muted};
export function StatusChip({status,label}:any){
  const text=label||statusLabel(status); if(!text) return null;
  const tone=statusTone(status||label);
  return <View accessibilityLabel={text} style={{backgroundColor:TONE_BG[tone],borderRadius:999,paddingHorizontal:10,paddingVertical:4,alignSelf:'flex-start'}}>
    <Text style={{color:TONE_FG[tone],fontSize:11,fontWeight:'800'}}>{t(text)}</Text></View>;
}
export function MetaRow({icon,text,strong}:any){
  if(!text) return null;
  return <View style={[s.row,{gap:6}]}><Ionicons name={icon} size={15} color={C.teal}/>
    <Text style={{color:strong?C.tealDeep:C.muted,fontSize:13,fontWeight:strong?'800':'500',flexShrink:1}}>{text}</Text></View>;
}
export function Toast({message,visible}:any){
  if(!visible||!message) return null;
  return <View accessibilityLiveRegion="polite" style={{position:'absolute',zIndex:99,elevation:9,left:16,right:16,bottom:24,backgroundColor:C.darker,borderRadius:14,padding:14,borderLeftWidth:5,borderLeftColor:C.gold}}>
    <Text style={{color:C.onDark,fontWeight:'700'}}>{t(String(message))}</Text></View>;
}
export function useToast(){
  const [message,setMessage]=useState('');
  const show=useCallback((m:string)=>{ setMessage(m); setTimeout(()=>setMessage(''),3200); },[]);
  return {message,show,visible:!!message};
}
export function ConfirmSheet({visible,title,body,confirmLabel='Confirm',cancelLabel='Cancel',destructive,onConfirm,onCancel}:any){
  return <Modal visible={!!visible} transparent animationType="slide" onRequestClose={onCancel}>
    <Pressable style={{flex:1,backgroundColor:'rgba(1,34,45,0.55)',justifyContent:'flex-end'}} onPress={onCancel}>
      <Pressable style={{backgroundColor:C.card,borderTopLeftRadius:24,borderTopRightRadius:24,padding:20,gap:12}} onPress={()=>{}}>
        <View style={{alignSelf:'center',width:44,height:5,borderRadius:3,backgroundColor:C.line}}/>
        <Text style={s.h2}>{t(title)}</Text>
        {body?<Text style={s.sub}>{t(body)}</Text>:null}
        <Pressable accessibilityRole="button" onPress={onConfirm} style={[s.btn,destructive&&{backgroundColor:C.danger}]}>
          <Text style={s.btnT}>{t(confirmLabel)}</Text></Pressable>
        <Pressable accessibilityRole="button" onPress={onCancel} style={s.ghost}><Text style={s.ghostT}>{t(cancelLabel)}</Text></Pressable>
      </Pressable>
    </Pressable>
  </Modal>;
}
export function Page({children,state}:any){
  return <ScrollView style={s.screen} contentContainerStyle={s.pad} refreshControl={state?<RefreshControl refreshing={false} onRefresh={state.reload}/>:undefined}>{children}</ScrollView>;
}
export function MenuRow({icon,title,sub,onPress,badge}:any){
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t(title)} style={[s.card,s.row,{minHeight:64}]}><View style={{width:42,height:42,borderRadius:12,backgroundColor:C.tealSoft,alignItems:'center',justifyContent:'center'}}><Ionicons name={icon} size={21} color={C.tealDark}/></View><View style={{flex:1}}><Text style={{fontWeight:'700',color:C.ink}}>{t(title)}</Text>{sub?<Text style={s.sub}>{t(sub)}</Text>:null}</View>{badge>0?<View style={{backgroundColor:C.gold,borderRadius:999,minWidth:24,height:24,paddingHorizontal:7,alignItems:'center',justifyContent:'center'}}><Text style={{color:C.ink,fontWeight:'800',fontSize:12}}>{badge>99?'99+':badge}</Text></View>:null}<Ionicons name="chevron-forward" size={18} color={C.muted}/></Pressable>;
}
// DEMO records are for testing only and are never verified artisans.
export function DemoBadge({item}:any){
  if(!isDemoItem(item)) return null;
  return <View style={{backgroundColor:C.gold,borderRadius:8,paddingHorizontal:8,paddingVertical:3,alignSelf:'flex-start'}}>
    <Text style={{color:C.ink,fontWeight:'800',fontSize:11}}>{t('DEMO')}</Text>
  </View>;
}
export function ItemCard({item,onPress}:any){
  const title=pick(item,['title','name','displayName','fullName','subject','trade','category','label','reference'],'Item');
  const trade=pick(item,['trade','category'],'');
  const rawSub=pick(item,['description','subtitle','status','message','body'],'');
  const loc=item?.location&&typeof item.location==='object'?[item.location.area,item.location.city].filter(Boolean).join(', '):pick(item,['location','city'],'');
  const sub=[trade&&trade!==title?trade:'',rawSub,loc].filter(Boolean).join(' · ');
  const img=pick(item,['photoUrl','photo','imageUrl','image_url','avatarUrl','avatar_url','image'],'');
  const priceKobo=item?.base_price_kobo??item?.priceKobo??item?.price_kobo;
  return <Pressable accessibilityRole={onPress?'button':undefined} accessibilityLabel={String(title)} onPress={onPress} style={[s.card,s.row]}>{img?<Image source={{uri:String(img),cache:'force-cache'}} accessibilityLabel={String(title)} style={{width:52,height:52,borderRadius:26}}/>:null}<View style={{flex:1,gap:3}}>
    <View style={[s.row,{gap:8}]}><Text style={{fontWeight:'700',color:C.ink,flexShrink:1}}>{String(title)}</Text><DemoBadge item={item}/>{isVerifiedArtisan(item)?<Ionicons name="checkmark-circle" size={16} color={C.teal}/>:null}</View>
    {sub?<Text style={s.sub} numberOfLines={2}>{String(sub)}</Text>:null}
    {priceKobo!=null&&Number(priceKobo)>0?<Text style={{fontWeight:'800',color:C.tealDark}}>{naira(priceKobo)}</Text>:null}
    {isDemoItem(item)?<Text style={{color:C.amber,fontSize:12,fontWeight:'600'}}>{t('Demo listing for testing. Not a verified artisan.')}</Text>:null}
  </View>{onPress?<Ionicons name="chevron-forward" size={18} color={C.muted}/>:null}</Pressable>;
}
export function Chips({options,value,onChange}:any){
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>{options.map((o:string)=><Pressable key={o} onPress={()=>onChange(o)} accessibilityRole="radio" accessibilityLabel={t(o)} accessibilityState={{selected:value===o}} style={[s.chip,value===o&&s.chipOn]}><Text maxFontSizeMultiplier={1.6} style={{color:value===o?'#fff':C.tealDark,fontWeight:'600'}}>{t(o)}</Text></Pressable>)}</ScrollView>;
}

// Canonical fee disclosure, shown wherever money/pricing is presented:
// clients pay a flat ₦500 platform fee plus a 1% guarantee levy on top of the job budget;
// artisans pay 10% commission on earnings (7% with Artiva Pro).
// Copy only: no money logic lives here.
export function FeeNote(){
  return <View style={[s.card,{backgroundColor:C.tealSoft,borderColor:C.teal}]}>
    <Text style={{fontWeight:'800',color:C.tealDark}}>{t('Fees, upfront')}</Text>
    <Text style={s.sub}>{t('Clients pay the job budget plus a flat ₦500 platform fee and a 1% guarantee levy.')}</Text>
    <Text style={s.sub}>{t('The 1% guarantee levy is capped at ₦50,000.')}</Text>
    <Text style={s.sub}>{t('Artisans pay 10% commission on earnings (7% with Artiva Pro).')}</Text>
  </View>;
}
