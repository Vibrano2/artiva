import React,{useCallback,useEffect,useState} from 'react';
import {View,Text,Pressable,TextInput,ScrollView,ActivityIndicator,StyleSheet,RefreshControl,Image} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {C,pick,naira} from '../lib/theme';
import {isDemoItem,isVerifiedArtisan} from '../lib/rules';
import {api} from '../lib/api';
import {t} from '../lib/i18n';
export const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:C.bg}, pad:{padding:16,gap:12},
  h1:{fontSize:26,fontWeight:'800',color:C.ink}, h2:{fontSize:18,fontWeight:'700',color:C.ink},
  sub:{color:C.muted,fontSize:14,lineHeight:20}, card:{backgroundColor:C.card,borderRadius:16,padding:16,borderWidth:1,borderColor:C.line,gap:6},
  btn:{backgroundColor:C.teal,borderRadius:14,paddingVertical:14,alignItems:'center'},
  btnT:{color:'#fff',fontWeight:'700',fontSize:16}, ghost:{borderWidth:1.5,borderColor:C.teal,borderRadius:14,paddingVertical:13,alignItems:'center',backgroundColor:'#fff'},
  ghostT:{color:C.tealDark,fontWeight:'700',fontSize:15},
  input:{backgroundColor:'#fff',borderWidth:1,borderColor:C.line,borderRadius:12,paddingHorizontal:14,paddingVertical:12,fontSize:15,color:C.ink},
  label:{fontWeight:'600',color:C.ink,fontSize:13}, chip:{backgroundColor:C.tealSoft,borderRadius:999,paddingHorizontal:12,paddingVertical:7},
  chipOn:{backgroundColor:C.teal}, row:{flexDirection:'row',alignItems:'center',gap:10},
  badge:{backgroundColor:'#FEF3C7',borderRadius:8,paddingHorizontal:8,paddingVertical:3,alignSelf:'flex-start'},
});
export function Btn({title,onPress,ghost,disabled}:{title:string;onPress?:()=>void;ghost?:boolean;disabled?:boolean}){
  return <Pressable disabled={disabled} onPress={onPress} style={[ghost?s.ghost:s.btn,disabled&&{opacity:.45}]}><Text style={ghost?s.ghostT:s.btnT}>{t(title)}</Text></Pressable>;
}
export function Field({label,placeholder,...p}:any){ return <View style={{gap:6}}>{label?<Text style={s.label}>{t(label)}</Text>:null}<TextInput placeholderTextColor="#94A3B8" style={s.input} placeholder={placeholder?t(placeholder):placeholder} {...p}/></View>; }
export function Empty({icon='search-outline',title,sub}:any){ return <View style={[s.card,{alignItems:'center',paddingVertical:32}]}><Ionicons name={icon} size={40} color={C.teal}/><Text style={s.h2}>{t(title)}</Text>{sub?<Text style={[s.sub,{textAlign:'center'}]}>{t(sub)}</Text>:null}</View>; }
export function useApi(path:string|null,deps:any[]=[]){
  const [data,setData]=useState<any>(null); const [err,setErr]=useState<string>(''); const [loading,setLoading]=useState(!!path);
  const load=useCallback(async()=>{ if(!path)return; setLoading(true); setErr(''); try{setData(await api(path));}catch(e:any){setErr(e.message||'Could not load');} setLoading(false); },[path,...deps]);
  useEffect(()=>{load();},[load]);
  return {data,err,loading,reload:load,setData};
}
export function Async({state,children,emptyTitle='Nothing here yet',emptySub}:any){
  if(state.loading) return <View style={{padding:40,alignItems:'center'}}><ActivityIndicator color={C.teal} size="large"/></View>;
  if(state.err) return <View style={s.pad}><Empty icon="cloud-offline-outline" title="Could not load" sub={state.err}/><Btn title="Retry" onPress={state.reload}/></View>;
  return children;
}
export function Page({children,state}:any){
  return <ScrollView style={s.screen} contentContainerStyle={s.pad} refreshControl={state?<RefreshControl refreshing={false} onRefresh={state.reload}/>:undefined}>{children}</ScrollView>;
}
export function MenuRow({icon,title,sub,onPress,badge}:any){
  return <Pressable onPress={onPress} style={[s.card,s.row]}><View style={{width:42,height:42,borderRadius:12,backgroundColor:C.tealSoft,alignItems:'center',justifyContent:'center'}}><Ionicons name={icon} size={21} color={C.tealDark}/></View><View style={{flex:1}}><Text style={{fontWeight:'700',color:C.ink}}>{t(title)}</Text>{sub?<Text style={s.sub}>{t(sub)}</Text>:null}</View>{badge>0?<View style={{backgroundColor:C.gold,borderRadius:999,minWidth:24,height:24,paddingHorizontal:7,alignItems:'center',justifyContent:'center'}}><Text style={{color:C.ink,fontWeight:'800',fontSize:12}}>{badge>99?'99+':badge}</Text></View>:null}<Ionicons name="chevron-forward" size={18} color={C.muted}/></Pressable>;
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
  return <Pressable onPress={onPress} style={[s.card,s.row]}>{img?<Image source={{uri:String(img)}} style={{width:52,height:52,borderRadius:26}}/>:null}<View style={{flex:1,gap:3}}>
    <View style={[s.row,{gap:8}]}><Text style={{fontWeight:'700',color:C.ink,flexShrink:1}}>{String(title)}</Text><DemoBadge item={item}/>{isVerifiedArtisan(item)?<Ionicons name="checkmark-circle" size={16} color={C.teal}/>:null}</View>
    {sub?<Text style={s.sub} numberOfLines={2}>{String(sub)}</Text>:null}
    {priceKobo!=null&&Number(priceKobo)>0?<Text style={{fontWeight:'800',color:C.tealDark}}>{naira(priceKobo)}</Text>:null}
    {isDemoItem(item)?<Text style={{color:C.amber,fontSize:12,fontWeight:'600'}}>{t('Demo listing for testing. Not a verified artisan.')}</Text>:null}
  </View>{onPress?<Ionicons name="chevron-forward" size={18} color={C.muted}/>:null}</Pressable>;
}
export function Chips({options,value,onChange}:any){
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8}}>{options.map((o:string)=><Pressable key={o} onPress={()=>onChange(o)} style={[s.chip,value===o&&s.chipOn]}><Text style={{color:value===o?'#fff':C.tealDark,fontWeight:'600'}}>{t(o)}</Text></Pressable>)}</ScrollView>;
}

// Canonical fee disclosure, shown wherever money/pricing is presented:
// clients pay a flat ₦500 platform fee plus a 1% guarantee levy on top of the job budget;
// artisans pay 10% commission on earnings (7% with Artiva Pro).
// Copy only: no money logic lives here.
export function FeeNote(){
  return <View style={[s.card,{backgroundColor:C.tealSoft,borderColor:C.teal}]}>
    <Text style={{fontWeight:'800',color:C.tealDark}}>{t('Fees, upfront')}</Text>
    <Text style={s.sub}>{t('Clients pay the job budget plus a flat ₦500 platform fee and a 1% guarantee levy.')}</Text>
    <Text style={s.sub}>{t('Artisans pay 10% commission on earnings (7% with Artiva Pro).')}</Text>
  </View>;
}
