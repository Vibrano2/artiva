import React,{useCallback,useEffect,useState} from 'react';
import {View,Text,Pressable,TextInput,ScrollView,StyleSheet,RefreshControl,Image,Modal,AccessibilityInfo} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {BrandIcon} from './brand-icons';
import {C,F,R,SHADOW,SHADOW_SOFT,SHADOW_LIFT,SHADOW_YELLOW,tintFor,pick,naira} from '../lib/theme';
import {isDemoItem,isVerifiedArtisan} from '../lib/rules';
import {statusLabel,statusTone,errorKind,Tone} from '../lib/cards';
import {api} from '../lib/api';
import {t} from '../lib/i18n';

// Premium shared layer (Part A): website brand teal #147A84, dark #06151F,
// ink #0E3B40, brand yellow #F5B700, Outfit headings / Jakarta body.
// Solid colours only: no gradients, no gold/metallic treatment. Decorative
// depth comes from solid circles/rings, layered shadows and yellow accents.
// Every pre-existing export and prop API is kept compatible for Part B.

// Respect the OS reduce-motion setting for press/animation feedback.
export function useReduceMotion(){
  const [reduce,setReduce]=useState(false);
  useEffect(()=>{
    let live=true;
    AccessibilityInfo.isReduceMotionEnabled().then(v=>{if(live)setReduce(!!v);}).catch(()=>{});
    const sub=AccessibilityInfo.addEventListener('reduceMotionChanged',(v:boolean)=>setReduce(!!v));
    return ()=>{live=false;sub?.remove?.();};
  },[]);
  return reduce;
}
// Subtle press feedback: slight scale + opacity, opacity-only under
// reduce motion. Returns a Pressable style function.
export function usePressStyle(){
  const reduce=useReduceMotion();
  return useCallback(({pressed}:any)=>pressed
    ? (reduce?{opacity:.75}:{opacity:.88,transform:[{scale:.985}]})
    : null,[reduce]);
}

export const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:C.bg}, pad:{padding:18,paddingBottom:36,gap:14},
  h1:{fontFamily:F.heading,fontSize:27,lineHeight:32,fontWeight:'800',color:C.ink},
  h2:{fontFamily:F.headingBold,fontSize:19,lineHeight:24,fontWeight:'700',color:C.ink},
  h3:{fontFamily:F.headingSemi,fontSize:16,lineHeight:21,fontWeight:'600',color:C.ink},
  sub:{fontFamily:F.body,color:C.muted,fontSize:14,lineHeight:20},
  card:{backgroundColor:C.card,borderRadius:R.card,padding:16,borderWidth:1,borderColor:C.lineSoft,gap:6,...SHADOW},
  btn:{backgroundColor:C.teal,borderRadius:R.btn,paddingVertical:14,paddingHorizontal:18,alignItems:'center',justifyContent:'center',minHeight:52,flexDirection:'row',gap:8,...SHADOW},
  btnYellow:{backgroundColor:C.yellow,borderRadius:R.btn,paddingVertical:14,paddingHorizontal:18,alignItems:'center',justifyContent:'center',minHeight:52,flexDirection:'row',gap:8,...SHADOW_YELLOW},
  btnDark:{backgroundColor:C.dark,borderRadius:R.btn,paddingVertical:14,paddingHorizontal:18,alignItems:'center',justifyContent:'center',minHeight:52,flexDirection:'row',gap:8,...SHADOW_LIFT},
  btnT:{fontFamily:F.bold,color:'#fff',fontWeight:'700',fontSize:16},
  btnYellowT:{fontFamily:F.extra,color:C.ink,fontWeight:'800',fontSize:16},
  ghost:{borderWidth:1.5,borderColor:C.teal,borderRadius:R.btn,paddingVertical:13,paddingHorizontal:18,alignItems:'center',justifyContent:'center',backgroundColor:'#fff',minHeight:52,flexDirection:'row',gap:8},
  ghostT:{fontFamily:F.bold,color:C.tealDark,fontWeight:'700',fontSize:15},
  input:{fontFamily:F.body,backgroundColor:'#fff',borderWidth:1.5,borderColor:C.line,borderRadius:R.input,paddingHorizontal:14,paddingVertical:12,fontSize:16,color:C.ink,minHeight:52},
  inputFocus:{borderColor:C.teal,backgroundColor:C.tealMist},
  label:{fontFamily:F.semi,fontWeight:'600',color:C.ink,fontSize:13},
  eyebrow:{fontFamily:F.extra,fontWeight:'800',color:C.tealDark,fontSize:11,letterSpacing:1.6,textTransform:'uppercase'},
  chip:{backgroundColor:'#fff',borderWidth:1.5,borderColor:C.line,borderRadius:999,paddingHorizontal:14,paddingVertical:10,minHeight:44,justifyContent:'center',flexDirection:'row',alignItems:'center',gap:6},
  chipOn:{backgroundColor:C.yellow,borderColor:C.yellow,...SHADOW_YELLOW},
  row:{flexDirection:'row',alignItems:'center',gap:10},
  badge:{backgroundColor:C.tealSoft,borderRadius:8,paddingHorizontal:8,paddingVertical:3,alignSelf:'flex-start'},
});

// Small solid icon tile, tint varied deterministically from the seed.
export function IconTile({icon,seed,size=44,radius=14,tint,iconSize}:any){
  const tone=tint||tintFor(seed||icon);
  return <View style={{width:size,height:size,borderRadius:radius,backgroundColor:tone.bg,alignItems:'center',justifyContent:'center'}}>
    <BrandIcon name={icon} size={iconSize||Math.round(size*0.5)} color={tone.fg}/></View>;
}

// Layered-shadow premium card. accent: 'yellow' | 'teal' | 'dark' top bar.
export function PremiumCard({children,onPress,style,accent,pad=true,accessibilityLabel}:any){
  const press=usePressStyle();
  const inner=<>
    {accent?<View style={{position:'absolute',top:0,left:18,right:18,height:4,borderBottomLeftRadius:4,borderBottomRightRadius:4,backgroundColor:accent==='yellow'?C.yellow:accent==='dark'?C.dark:C.teal}}/>:null}
    {children}</>;
  const cardStyle=[{backgroundColor:C.card,borderRadius:R.card,borderWidth:1,borderColor:C.lineSoft,gap:8,overflow:'hidden' as const,...(pad?{padding:18}:{}),...SHADOW_LIFT},style];
  if(!onPress) return <View style={[{borderRadius:R.card,...SHADOW_SOFT}]}><View style={cardStyle}>{inner}</View></View>;
  return <View style={{borderRadius:R.card,...SHADOW_SOFT}}>
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={({pressed}:any)=>[...cardStyle,press({pressed})]}>{inner}</Pressable></View>;
}

// Dark teal hero panel: solid decorative circles/rings, yellow accent bar,
// optional logo: owner-supplied white lockup, readable on the dark hero.
export function HeroPanel({eyebrow,title,sub,children,logo=false,right,style}:any){
  return <View style={[{backgroundColor:C.heroTeal,borderRadius:R.hero,padding:22,gap:10,overflow:'hidden',...SHADOW_LIFT},style]}>
    <View pointerEvents="none" style={{position:'absolute',width:230,height:230,borderRadius:115,backgroundColor:C.darkTeal,right:-90,top:-110}}/>
    <View pointerEvents="none" style={{position:'absolute',width:150,height:150,borderRadius:75,borderWidth:18,borderColor:C.heroRing,right:-40,bottom:-80,opacity:.55}}/>
    <View pointerEvents="none" style={{position:'absolute',width:54,height:54,borderRadius:27,backgroundColor:C.heroDot,left:-18,bottom:-24}}/>
    <View pointerEvents="none" style={{position:'absolute',width:12,height:12,borderRadius:6,backgroundColor:C.yellow,right:34,top:30}}/>
    <View style={[s.row,{alignItems:'flex-start'}]}>
      <View style={{flex:1,gap:8}}>
        {logo===true
          ? <Image source={require('../../assets/logo-white.png')} accessibilityLabel="Artiva" resizeMode="contain" style={{width:104,height:99,alignSelf:'flex-start'}}/>
          : logo||null}
        {eyebrow?<Text style={[s.eyebrow,{color:C.yellow}]}>{t(eyebrow)}</Text>:null}
      </View>
      {right||null}
    </View>
    {title?<Text style={{fontFamily:F.heading,fontSize:29,lineHeight:34,fontWeight:'800',color:C.onDark}}>{t(title)}</Text>:null}
    <View style={{width:52,height:5,borderRadius:3,backgroundColor:C.yellow}}/>
    {sub?<Text style={{fontFamily:F.body,color:C.onDarkMuted,fontSize:15,lineHeight:22}}>{t(sub)}</Text>:null}
    {children}
  </View>;
}

// Honest trust strip: only claims the product actually enforces. Pass
// `items` ([{icon,title,sub}]) to override; dark for use inside heroes.
const TRUST_DEFAULT=[
  {icon:'shield-checkmark-outline',title:'Verified means checked',sub:'Badges only on checked artisans'},
  {icon:'receipt-outline',title:'Fees upfront',sub:'Shown before you pay'},
  {icon:'chatbubbles-outline',title:'Stay on Artiva',sub:'Chat and pay in the app'},
];
export function TrustStrip({items=TRUST_DEFAULT,dark,style}:any){
  return <View style={[{flexDirection:'row',gap:10},style]}>
    {items.map((it:any,i:number)=>
      <View key={i} style={{flex:1,backgroundColor:dark?'rgba(255,255,255,0.08)':C.card,borderWidth:1,borderColor:dark?'rgba(255,255,255,0.14)':C.lineSoft,borderRadius:R.tile,padding:12,gap:6,...(dark?{}:SHADOW)}}>
        <View style={{width:34,height:34,borderRadius:17,backgroundColor:i%2?C.yellow:C.tealSoft,alignItems:'center',justifyContent:'center'}}>
          <BrandIcon name={it.icon} size={18} color={i%2?C.ink:C.tealDark}/></View>
        <Text style={{fontFamily:F.extra,fontWeight:'800',fontSize:12.5,lineHeight:16,color:dark?C.onDark:C.ink}}>{t(it.title)}</Text>
        {it.sub?<Text style={{fontFamily:F.body,fontSize:11.5,lineHeight:15,color:dark?C.onDarkMuted:C.muted}}>{t(it.sub)}</Text>:null}
      </View>)}
  </View>;
}

export function SectionHead({eyebrow,title,sub,actionLabel,onAction,right,style}:any){
  return <View style={[{gap:4},style]}>
    <View style={s.row}>
      <View style={{width:5,height:26,borderRadius:3,backgroundColor:C.yellow}}/>
      <View style={{flex:1,gap:1}}>
        {eyebrow?<Text style={s.eyebrow}>{t(eyebrow)}</Text>:null}
        <Text style={s.h2}>{t(title)}</Text>
      </View>
      {right||(actionLabel?<Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={t(actionLabel)} hitSlop={8}
        style={{flexDirection:'row',alignItems:'center',gap:2,backgroundColor:C.tealSoft,borderRadius:999,paddingHorizontal:12,paddingVertical:7}}>
        <Text style={{fontFamily:F.bold,fontWeight:'700',color:C.tealDark,fontSize:13}}>{t(actionLabel)}</Text>
        <BrandIcon name="arrow-forward" size={14} color={C.tealDark}/></Pressable>:null)}
    </View>
    {sub?<Text style={[s.sub,{marginLeft:15}]}>{t(sub)}</Text>:null}
  </View>;
}

// Trade/category icon mapping so Part B tiles stay consistent.
export const TRADE_ICONS:any={
  electricians:'flash-outline',plumbers:'water-outline',carpenters:'hammer-outline',
  'ac technicians':'snow-outline','generator repairers':'power-outline',
  'borehole repair technicians':'water-outline',welders:'flame-outline',tilers:'grid-outline',
  pop:'layers-outline','aluminium fabricators':'construct-outline',mechanics:'car-outline',
  'home cleaners':'sparkles-outline','laundry services':'shirt-outline',movers:'cube-outline',
  gardeners:'leaf-outline','cctv installers':'videocam-outline',barbers:'cut-outline',
  hairdressers:'cut-outline','makeup artists':'color-palette-outline',tailors:'shirt-outline',
  tutors:'book-outline',nurses:'medkit-outline',caregivers:'heart-outline',
  'event photographers':'camera-outline',painters:'color-fill-outline',
};
export const tradeIcon=(trade:any)=>TRADE_ICONS[String(trade||'').trim().toLowerCase()]||'construct-outline';

// Category tile: icon in a tinted (or yellow when selected) circle.
export function CategoryTile({icon,label,sub,onPress,selected,badge,style}:any){
  const press=usePressStyle();
  const tone=tintFor(label||icon);
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t(label)}
    accessibilityState={{selected:!!selected}}
    style={({pressed}:any)=>[{flex:1,minWidth:96,backgroundColor:selected?C.yellowMist:C.card,borderWidth:1.5,borderColor:selected?C.yellow:C.lineSoft,borderRadius:R.tile,padding:14,gap:8,...SHADOW},style,press({pressed})]}>
    <View style={{width:52,height:52,borderRadius:26,backgroundColor:selected?C.yellow:tone.bg,alignItems:'center',justifyContent:'center',...(selected?SHADOW_YELLOW:{})}}>
      <BrandIcon name={icon||tradeIcon(label)} size={25} color={selected?C.ink:tone.fg}/>
      {badge!=null&&badge!==''?<View style={{position:'absolute',top:-4,right:-8,backgroundColor:C.teal,borderRadius:999,minWidth:20,height:20,paddingHorizontal:5,alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'#fff'}}>
        <Text style={{color:'#fff',fontFamily:F.extra,fontWeight:'800',fontSize:10}}>{badge}</Text></View>:null}
    </View>
    <Text numberOfLines={2} style={{fontFamily:F.bold,fontWeight:'700',color:C.ink,fontSize:14,lineHeight:18}}>{t(label)}</Text>
    {sub?<Text numberOfLines={1} style={{fontFamily:F.body,color:C.muted,fontSize:12}}>{t(sub)}</Text>:null}
  </Pressable>;
}

export function StatPill({icon,label,value,tone='light',onPress,style}:any){
  const press=usePressStyle();
  const tones:any={
    light:{bg:C.card,fg:C.ink,sub:C.muted,border:C.lineSoft,iconBg:C.tealSoft,iconFg:C.tealDark},
    teal:{bg:C.tealSoft,fg:C.tealDeep,sub:C.tealDark,border:C.tealTint,iconBg:'#fff',iconFg:C.tealDark},
    yellow:{bg:C.yellowSoft,fg:C.ink,sub:C.inkSoft,border:C.yellowTint,iconBg:C.yellow,iconFg:C.ink},
    dark:{bg:C.dark,fg:C.onDark,sub:C.onDarkMuted,border:C.dark,iconBg:C.heroTeal,iconFg:C.yellow},
  };
  const th=tones[tone]||tones.light;
  const body=<>
    {icon?<View style={{width:32,height:32,borderRadius:16,backgroundColor:th.iconBg,alignItems:'center',justifyContent:'center'}}>
      <BrandIcon name={icon} size={16} color={th.iconFg}/></View>:null}
    <View style={{flexShrink:1}}>
      {value!=null&&value!==''?<Text numberOfLines={1} style={{fontFamily:F.extra,fontWeight:'800',color:th.fg,fontSize:15}}>{String(value)}</Text>:null}
      {label?<Text numberOfLines={1} style={{fontFamily:F.semi,fontWeight:'600',color:th.sub,fontSize:11.5}}>{t(label)}</Text>:null}
    </View></>;
  const base=[{flexDirection:'row' as const,alignItems:'center' as const,gap:8,backgroundColor:th.bg,borderWidth:1,borderColor:th.border,borderRadius:999,paddingVertical:7,paddingHorizontal:12,alignSelf:'flex-start' as const,...SHADOW},style];
  if(!onPress) return <View style={base}>{body}</View>;
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t(label||String(value||''))}
    style={({pressed}:any)=>[...base,press({pressed})]}>{body}</Pressable>;
}

export const initialsOf=(name:any)=>String(name||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]?.toUpperCase()).join('')||'?';
// Avatar with yellow/teal ring and honest initials fallback. The verified
// tick renders only when the caller passes verified from a real record.
export function AvatarRing({name,uri,size=56,verified,demo,style}:any){
  const tone=tintFor(name);
  return <View style={[{width:size,height:size},style]}>
    <View style={{width:size,height:size,borderRadius:size/2,borderWidth:2.5,borderColor:demo?C.yellow:C.teal,padding:2,backgroundColor:'#fff'}}>
      {uri
        ? <Image source={{uri:String(uri),cache:'force-cache'}} accessibilityLabel={String(name||'')} style={{flex:1,borderRadius:size/2,backgroundColor:C.tealSoft}}/>
        : <View style={{flex:1,borderRadius:size/2,backgroundColor:tone.bg,alignItems:'center',justifyContent:'center'}}>
            <Text style={{fontFamily:F.headingBold,fontWeight:'700',color:tone.fg,fontSize:Math.round(size*0.34)}}>{initialsOf(name)}</Text></View>}
    </View>
    {verified?<View style={{position:'absolute',right:-2,bottom:-2,width:Math.max(18,size*0.36),height:Math.max(18,size*0.36),borderRadius:999,backgroundColor:C.teal,borderWidth:2,borderColor:'#fff',alignItems:'center',justifyContent:'center'}}>
      <BrandIcon name="checkmark" size={Math.max(10,size*0.2)} color="#fff"/></View>:null}
  </View>;
}

// Btn keeps title/onPress/ghost/disabled; variant adds yellow/dark/danger,
// icon adds a leading Ionicons glyph.
export function Btn({title,onPress,ghost,disabled,variant,icon,style}:any){
  const press=usePressStyle();
  const v=variant||(ghost?'ghost':'teal');
  const box=v==='yellow'?s.btnYellow:v==='dark'?s.btnDark:v==='ghost'?s.ghost:v==='danger'?[s.btn,{backgroundColor:C.danger}]:s.btn;
  const txt=v==='yellow'?s.btnYellowT:v==='ghost'?s.ghostT:s.btnT;
  const iconColor=v==='yellow'?C.ink:v==='ghost'?C.tealDark:'#fff';
  return <Pressable disabled={disabled} onPress={onPress} accessibilityRole="button"
    accessibilityLabel={t(title)} accessibilityState={{disabled:!!disabled}}
    style={({pressed}:any)=>[box,style,disabled&&{opacity:.45},!disabled&&press({pressed})]}>
    {icon?<BrandIcon name={icon} size={19} color={iconColor}/>:null}
    <Text maxFontSizeMultiplier={1.6} style={txt}>{t(title)}</Text></Pressable>;
}
export function Field({label,placeholder,icon,hint,error,style,onFocus,onBlur,...p}:any){
  const [focused,setFocused]=useState(false);
  return <View style={{gap:6}}>
    {label?<Text style={s.label}>{t(label)}</Text>:null}
    <View style={[s.row,{gap:0}]}>
      {icon?<View style={{position:'absolute',left:13,zIndex:1}}><BrandIcon name={icon} size={19} color={focused?C.teal:C.muted}/></View>:null}
      <TextInput accessibilityLabel={label?t(label):(placeholder?t(placeholder):undefined)}
        placeholderTextColor={C.muted}
        style={[s.input,{flex:1},icon&&{paddingLeft:42},focused&&s.inputFocus,error&&{borderColor:C.danger},p.multiline&&{minHeight:96,textAlignVertical:'top'},style]}
        placeholder={placeholder?t(placeholder):placeholder}
        onFocus={(e:any)=>{setFocused(true);onFocus?.(e);}}
        onBlur={(e:any)=>{setFocused(false);onBlur?.(e);}} {...p}/>
    </View>
    {error?<Text accessibilityLiveRegion="polite" style={{color:C.danger,fontSize:13,fontFamily:F.semi,fontWeight:'600'}}>{t(error)}</Text>
      :hint?<Text style={{color:C.muted,fontSize:12.5,fontFamily:F.body}}>{t(hint)}</Text>:null}
  </View>;
}
export function Empty({icon='search-outline',title,sub,actionLabel,onAction,children}:any){
  return <PremiumCard style={{alignItems:'center',paddingVertical:34,paddingHorizontal:24,gap:10}}>
    <View style={{width:96,height:96,borderRadius:48,backgroundColor:C.tealMist,alignItems:'center',justifyContent:'center'}}>
      <View style={{width:70,height:70,borderRadius:35,borderWidth:2,borderColor:C.tealRing,backgroundColor:'#fff',alignItems:'center',justifyContent:'center'}}>
        <BrandIcon name={icon} size={32} color={C.teal}/>
        <View style={{position:'absolute',top:6,right:8,width:11,height:11,borderRadius:6,backgroundColor:C.yellow}}/>
      </View>
    </View>
    <Text style={[s.h2,{textAlign:'center'}]}>{t(title)}</Text>
    <View style={{width:40,height:4,borderRadius:2,backgroundColor:C.yellow}}/>
    {sub?<Text style={[s.sub,{textAlign:'center'}]}>{t(sub)}</Text>:null}
    {children}
    {actionLabel?<View style={{alignSelf:'stretch',marginTop:4}}><Btn variant="yellow" title={actionLabel} onPress={onAction}/></View>:null}
  </PremiumCard>;
}
export function useApi(path:string|null,deps:any[]=[]){
  const [data,setData]=useState<any>(null); const [err,setErr]=useState<string>(''); const [errObj,setErrObj]=useState<any>(null); const [loading,setLoading]=useState(!!path);
  const load=useCallback(async()=>{ if(!path)return; setLoading(true); setErr(''); try{setData(await api(path));setErrObj(null);}catch(e:any){setErr(e.message||t('Could not load'));setErrObj(e);} setLoading(false); },[path,...deps]);
  useEffect(()=>{load();},[load]);
  return {data,err,errObj,loading,reload:load,setData};
}
export function SkeletonList({rows=4}:{rows?:number}){
  return <View accessibilityLabel={t('Loading')} style={{gap:14}}>{Array.from({length:rows}).map((_,i)=>
    <View key={i} style={[s.card,{gap:12,padding:18}]}>
      <View style={s.row}>
        <View style={{width:52,height:52,borderRadius:26,backgroundColor:C.skeleton}}/>
        <View style={{flex:1,gap:8}}>
          <View style={{height:16,width:'55%',borderRadius:8,backgroundColor:C.skeleton}}/>
          <View style={{height:12,width:'40%',borderRadius:6,backgroundColor:C.skeleton}}/>
        </View>
        <View style={{height:22,width:56,borderRadius:999,backgroundColor:C.yellowSoft}}/>
      </View>
      <View style={{height:12,width:'85%',borderRadius:6,backgroundColor:C.skeleton}}/>
      <View style={{height:12,width:'62%',borderRadius:6,backgroundColor:C.skeleton}}/>
    </View>)}</View>;
}
export function Async({state,children}:any){
  if(state.loading && !state.data) return <SkeletonList/>;
  if(state.err && !state.data){
    const kind=errorKind(state.errObj||state.err);
    const title=kind==='session'?'Session expired':kind==='offline'?'You appear to be offline':kind==='server'?'Service unavailable':'Could not load';
    const sub=kind==='session'?'Sign in again to continue.':kind==='offline'?'Check your connection, then retry.':String(state.err);
    return <View style={{gap:12}}><Empty icon={kind==='session'?'lock-closed-outline':'cloud-offline-outline'} title={title} sub={sub}/><Btn variant="yellow" title="Retry" onPress={state.reload}/></View>;
  }
  return children;
}
const TONE_BG:Record<Tone,string>={teal:C.tealSoft,gold:C.goldSoft,green:'#DCFCE7',red:'#FEE2E2',muted:C.tealMist};
const TONE_FG:Record<Tone,string>={teal:C.tealDeep,gold:C.ink,green:'#166534',red:C.danger,muted:C.muted};
const TONE_DOT:Record<Tone,string>={teal:C.teal,gold:C.yellow,green:C.green,red:C.danger,muted:C.muted};
export function StatusChip({status,label}:any){
  const text=label||statusLabel(status); if(!text) return null;
  const tone=statusTone(status||label);
  return <View accessibilityLabel={text} style={{flexDirection:'row',alignItems:'center',gap:6,backgroundColor:TONE_BG[tone],borderRadius:999,paddingHorizontal:10,paddingVertical:5,alignSelf:'flex-start'}}>
    <View style={{width:7,height:7,borderRadius:4,backgroundColor:TONE_DOT[tone]}}/>
    <Text style={{color:TONE_FG[tone],fontSize:11,fontFamily:F.extra,fontWeight:'800'}}>{t(text)}</Text></View>;
}
export function MetaRow({icon,text,strong}:any){
  if(!text) return null;
  return <View style={[s.row,{gap:7}]}>
    <View style={{width:24,height:24,borderRadius:8,backgroundColor:strong?C.yellowSoft:C.tealMist,alignItems:'center',justifyContent:'center'}}>
      <BrandIcon name={icon} size={14} color={strong?C.ink:C.teal}/></View>
    <Text style={{color:strong?C.tealDeep:C.muted,fontSize:13,fontFamily:strong?F.bold:F.medium,fontWeight:strong?'800':'500',flexShrink:1}}>{text}</Text></View>;
}
export function Toast({message,visible}:any){
  if(!visible||!message) return null;
  return <View accessibilityLiveRegion="polite" style={{position:'absolute',zIndex:99,left:16,right:16,bottom:24,backgroundColor:C.darker,borderRadius:16,padding:15,borderLeftWidth:5,borderLeftColor:C.yellow,flexDirection:'row',gap:10,alignItems:'center',...SHADOW_LIFT}}>
    <BrandIcon name="checkmark-circle" size={20} color={C.yellow}/>
    <Text style={{flex:1,color:C.onDark,fontFamily:F.bold,fontWeight:'700'}}>{t(String(message))}</Text></View>;
}
export function useToast(){
  const [message,setMessage]=useState('');
  const show=useCallback((m:string)=>{ setMessage(m); setTimeout(()=>setMessage(''),3200); },[]);
  return {message,show,visible:!!message};
}
export function ConfirmSheet({visible,title,body,confirmLabel='Confirm',cancelLabel='Cancel',destructive,onConfirm,onCancel}:any){
  const reduce=useReduceMotion();
  return <Modal visible={!!visible} transparent animationType={reduce?'fade':'slide'} onRequestClose={onCancel}>
    <Pressable style={{flex:1,backgroundColor:'rgba(6,21,31,0.55)',justifyContent:'flex-end'}} onPress={onCancel}>
      <Pressable style={{backgroundColor:C.card,borderTopLeftRadius:28,borderTopRightRadius:28,padding:22,gap:12}} onPress={()=>{}}>
        <View style={{alignSelf:'center',width:46,height:5,borderRadius:3,backgroundColor:C.yellow}}/>
        <Text style={s.h2}>{t(title)}</Text>
        {body?<Text style={s.sub}>{t(body)}</Text>:null}
        <Btn variant={destructive?'danger':'yellow'} title={confirmLabel} onPress={onConfirm}/>
        <Btn ghost title={cancelLabel} onPress={onCancel}/>
      </Pressable>
    </Pressable>
  </Modal>;
}
// Page: richer ground with solid decorative circles clipped at the top,
// roomier padding. Props stay {children,state}; pad=false for full-bleed.
export function Page({children,state,pad=true,style,contentStyle}:any){
  return <View style={[s.screen,style]}>
    <View pointerEvents="none" style={{position:'absolute',width:280,height:280,borderRadius:140,backgroundColor:C.tealMist,right:-130,top:-170}}/>
    <View pointerEvents="none" style={{position:'absolute',width:130,height:130,borderRadius:65,backgroundColor:C.yellowMist,left:-70,top:-60}}/>
    <ScrollView style={{flex:1,backgroundColor:'transparent'}}
      contentContainerStyle={[pad?s.pad:{paddingBottom:36,gap:14},contentStyle]}
      refreshControl={state?<RefreshControl refreshing={false} onRefresh={state.reload} tintColor={C.teal} colors={[C.teal]}/>:undefined}>{children}</ScrollView>
  </View>;
}
export function MenuRow({icon,title,sub,onPress,badge,tint,right,danger}:any){
  const press=usePressStyle();
  const tone=danger?{bg:'#FEE2E2',fg:C.danger}:(tint||tintFor(title||icon));
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={t(title)}
    style={({pressed}:any)=>[s.card,s.row,{minHeight:68,paddingVertical:13},press({pressed})]}>
    <View style={{width:46,height:46,borderRadius:15,backgroundColor:tone.bg,alignItems:'center',justifyContent:'center'}}>
      <BrandIcon name={icon} size={22} color={tone.fg}/></View>
    <View style={{flex:1,gap:1}}>
      <Text style={{fontFamily:F.bold,fontWeight:'700',color:danger?C.danger:C.ink,fontSize:15}}>{t(title)}</Text>
      {sub?<Text style={s.sub}>{t(sub)}</Text>:null}</View>
    {badge>0?<View style={{backgroundColor:C.yellow,borderRadius:999,minWidth:25,height:25,paddingHorizontal:7,alignItems:'center',justifyContent:'center'}}>
      <Text style={{color:C.ink,fontFamily:F.extra,fontWeight:'800',fontSize:12}}>{badge>99?'99+':badge}</Text></View>:null}
    {right||<View style={{width:28,height:28,borderRadius:14,backgroundColor:C.tealMist,alignItems:'center',justifyContent:'center'}}>
      <BrandIcon name="chevron-forward" size={16} color={C.tealDark}/></View>}
  </Pressable>;
}
// DEMO badge: shown only on demo artisan cards and the artisan profile.
// Demo artisans are never shown as verified.
export function DemoBadge({item}:any){
  if(!isDemoItem(item)) return null;
  return <View style={{backgroundColor:C.yellow,borderRadius:8,paddingHorizontal:8,paddingVertical:3,alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:4}}>
    <BrandIcon name="flask-outline" size={11} color={C.ink}/>
    <Text style={{color:C.ink,fontFamily:F.extra,fontWeight:'800',fontSize:11,letterSpacing:.6}}>{t('DEMO')}</Text>
  </View>;
}
export function ItemCard({item,onPress}:any){
  const press=usePressStyle();
  const title=pick(item,['title','name','displayName','fullName','subject','trade','category','label','reference'],'Item');
  const trade=pick(item,['trade','category'],'');
  const rawSub=pick(item,['description','subtitle','status','message','body'],'');
  const loc=item?.location&&typeof item.location==='object'?[item.location.area,item.location.city].filter(Boolean).join(', '):pick(item,['location','city'],'');
  const sub=[trade&&trade!==title?trade:'',rawSub,loc].filter(Boolean).join(' · ');
  const img=pick(item,['photoUrl','photo','imageUrl','image_url','avatarUrl','avatar_url','image'],'');
  const priceKobo=item?.base_price_kobo??item?.priceKobo??item?.price_kobo;
  const verified=!isDemoItem(item)&&isVerifiedArtisan(item);
  return <Pressable accessibilityRole={onPress?'button':undefined} accessibilityLabel={String(title)} onPress={onPress}
    style={({pressed}:any)=>[s.card,s.row,{alignItems:'flex-start'},onPress&&press({pressed})]}>
    <AvatarRing name={title} uri={img||undefined} size={54} verified={verified}/>
    <View style={{flex:1,gap:3}}>
      <View style={[s.row,{gap:8,flexWrap:'wrap'}]}>
        <Text style={{fontFamily:F.extra,fontWeight:'800',color:C.ink,fontSize:15.5,flexShrink:1}}>{String(title)}</Text>
</View>
      {sub?<Text style={s.sub} numberOfLines={2}>{String(sub)}</Text>:null}
      {priceKobo!=null&&Number(priceKobo)>0?<Text style={{fontFamily:F.extra,fontWeight:'800',color:C.tealDark}}>{naira(priceKobo)}</Text>:null}
    </View>
    {onPress?<View style={{width:28,height:28,borderRadius:14,backgroundColor:C.tealMist,alignItems:'center',justifyContent:'center'}}>
      <BrandIcon name="chevron-forward" size={16} color={C.tealDark}/></View>:null}
  </Pressable>;
}
// Chips: selected is brand yellow with ink text and a teal dot. Options may
// be strings (existing API) or {label,value,icon} objects.
export function Chips({options,value,onChange}:any){
  const press=usePressStyle();
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8,paddingVertical:2}}>
    {options.map((o:any)=>{
      const label=typeof o==='string'?o:(o.label??o.value); const val=typeof o==='string'?o:(o.value??o.label);
      const on=value===val;
      return <Pressable key={String(val)} onPress={()=>onChange(val)} accessibilityRole="radio"
        accessibilityLabel={t(label)} accessibilityState={{selected:on}}
        style={({pressed}:any)=>[s.chip,on&&s.chipOn,press({pressed})]}>
        {on?<View style={{width:7,height:7,borderRadius:4,backgroundColor:C.tealDeep}}/>:null}
        {o?.icon?<BrandIcon name={o.icon} size={15} color={on?C.ink:C.tealDark}/>:null}
        <Text maxFontSizeMultiplier={1.6} style={{color:on?C.ink:C.tealDark,fontFamily:on?F.extra:F.semi,fontWeight:on?'800':'600',fontSize:13.5}}>{t(label)}</Text>
      </Pressable>;})}
  </ScrollView>;
}

// Canonical fee disclosure, shown wherever money/pricing is presented:
// clients pay a flat ₦500 platform fee plus a 1% guarantee levy on top of the job budget;
// artisans pay 10% commission on earnings (7% with Artiva Pro).
// Copy only: no money logic lives here.
export function FeeNote(){
  return <View style={[s.card,{backgroundColor:C.yellowMist,borderColor:C.yellowTint,borderLeftWidth:5,borderLeftColor:C.yellow,gap:5}]}>
    <View style={[s.row,{gap:8}]}>
      <View style={{width:30,height:30,borderRadius:15,backgroundColor:C.yellow,alignItems:'center',justifyContent:'center'}}>
        <BrandIcon name="receipt-outline" size={16} color={C.ink}/></View>
      <Text style={{fontFamily:F.extra,fontWeight:'800',color:C.ink,fontSize:15}}>{t('Fees, upfront')}</Text>
    </View>
    <Text style={s.sub}>{t('Clients pay the job budget plus a flat ₦500 platform fee and a 1% guarantee levy.')}</Text>
    <Text style={s.sub}>{t('The 1% guarantee levy is capped at ₦50,000.')}</Text>
    <Text style={s.sub}>{t('Artisans pay 10% commission on earnings (7% with Artiva Pro).')}</Text>
  </View>;
}
