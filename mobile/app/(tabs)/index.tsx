import React from 'react';
import {View,Text,Pressable} from 'react-native';
import {useRouter} from 'expo-router';
import {BrandIcon} from '../../src/components/brand-icons';
import {C,F,TRADES,asList,pick,naira} from '../../src/lib/theme';
import {s,Page,Async,Empty,useApi,MenuRow,Btn,HeroPanel,TrustStrip,SectionHead,CategoryTile} from '../../src/components/ui';
import {ArtisanCard} from '../../src/components/cards';
import {useAuth} from '../../src/lib/auth';
import {t} from '../../src/lib/i18n';
const ICONS:any={Electricians:'flash-outline',Plumbers:'water-outline',Carpenters:'hammer-outline','AC technicians':'snow-outline','Generator repairers':'battery-charging-outline','Borehole repair technicians':'water-outline',Welders:'flame-outline',Tilers:'grid-outline',PoP:'layers-outline','Aluminium fabricators':'construct-outline',Mechanics:'car-outline','Home cleaners':'sparkles-outline',Barbers:'cut-outline',Tailors:'shirt-outline',Painters:'color-palette-outline'};
export default function Home(){
  const router=useRouter(); const {user,profile}=useAuth();
  const st=useApi('/api/artisans?limit=10');
  const wallet=useApi(user?'/api/wallet/me':null);
  const list=asList(st.data);
  const name=pick(profile||{},['first_name','firstName','name'],user?.displayName||'there');
  return <Page state={st}>
    <View style={[s.row,{justifyContent:'space-between',marginTop:24}]}>
      <View style={{flex:1,gap:2}}>
        <Text style={[s.sub,{fontFamily:F.semi,fontWeight:'600'}]}>{t('Hi,')} {String(name)}</Text>
        <Text style={s.h1}>{t('Find trusted artisans')}</Text>
      </View>
      <Pressable onPress={()=>router.push('/notifications')} accessibilityRole="button" accessibilityLabel={t('Notifications')}
        style={{width:48,height:48,borderRadius:24,backgroundColor:C.card,borderWidth:1,borderColor:C.line,alignItems:'center',justifyContent:'center'}}>
        <BrandIcon name="notifications-outline" size={24} color={C.tealDeep}/>
      </Pressable>
    </View>

    <HeroPanel title="Post a job, compare sealed quotes"
      sub="Artisans never see each other prices. Payment is held safely until the job is done."
      style={{paddingBottom:42}}>
      <View style={[s.row,{gap:10,marginTop:6}]}>
        <View style={{flex:1}}><Btn variant="yellow" title="Post a job" onPress={()=>router.push('/(tabs)/post')}/></View>
        <Pressable onPress={()=>router.push('/explore')} accessibilityRole="button" accessibilityLabel={t('Explore')}
          style={{flex:1,minHeight:52,borderRadius:14,borderWidth:1.5,borderColor:C.gold,alignItems:'center',justifyContent:'center',paddingHorizontal:12}}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{fontFamily:F.bold,fontWeight:'700',color:C.gold}}>{t('Explore trades')}</Text>
        </Pressable>
      </View>
    </HeroPanel>

    <Pressable onPress={()=>router.push('/(tabs)/search')} accessibilityRole="button" accessibilityLabel={t('Search for a service...')}
      style={{marginTop:-26,marginHorizontal:8,backgroundColor:C.card,borderRadius:18,borderWidth:1,borderColor:C.line,paddingHorizontal:16,minHeight:58,flexDirection:'row',alignItems:'center',gap:12,shadowColor:C.tealDeep,shadowOpacity:0.12,shadowRadius:14,shadowOffset:{width:0,height:6},elevation:4}}>
      <View style={{width:38,height:38,borderRadius:12,backgroundColor:C.goldSoft,alignItems:'center',justifyContent:'center'}}>
        <BrandIcon name="search-outline" size={20} color={C.tealDeep}/>
      </View>
      <Text style={{flex:1,color:C.muted,fontFamily:F.body,fontSize:15}}>{t('Search for a service...')}</Text>
      <BrandIcon name="options-outline" size={20} color={C.teal}/>
    </Pressable>

    <TrustStrip items={[
      {icon:'shield-checkmark-outline',title:'Protected payments',sub:'Held safely until the job is done'},
      {icon:'pricetag-outline',title:'Sealed quotes',sub:'No rival prices shown'},
      {icon:'star-outline',title:'Ratings and reviews',sub:'From completed Artiva jobs'},
    ]}/>

    {user?<Pressable onPress={()=>router.push('/wallet')} accessibilityRole="button" accessibilityLabel={t('Wallet credit')}
      style={{backgroundColor:C.dark,borderRadius:24,padding:20,gap:12,overflow:'hidden'}}>
      <View style={{position:'absolute',right:-36,top:-36,width:128,height:128,borderRadius:64,backgroundColor:C.darkSurface}}/>
      <View style={[s.row,{justifyContent:'space-between'}]}>
        <View style={[s.row,{gap:8}]}>
          <View style={{width:36,height:36,borderRadius:12,backgroundColor:C.gold,alignItems:'center',justifyContent:'center'}}>
            <BrandIcon name="wallet-outline" size={19} color={C.ink}/>
          </View>
          <Text style={{color:C.gold,fontFamily:F.bold,fontWeight:'700'}}>{t('Wallet credit')}</Text>
        </View>
        <BrandIcon name="chevron-forward" size={18} color={C.onDarkMuted}/>
      </View>
      <Text style={{color:'#fff',fontSize:34,fontFamily:F.heading,fontWeight:'800'}}>{wallet.loading?'…':wallet.err?'—':naira((wallet.data?.data||wallet.data||{}).available_kobo??0)}</Text>
    </Pressable>:null}

    <SectionHead title="Categories"
      actionLabel="Explore" onAction={()=>router.push('/explore')}/>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>{TRADES.slice(0,12).map((trade)=>
      <View key={trade} style={{width:'31%',flexGrow:1}}>
        <CategoryTile icon={ICONS[trade]||'construct-outline'} label={trade}
          onPress={()=>router.push({pathname:'/(tabs)/search',params:{trade}})}/>
      </View>)}</View>

    <SectionHead title="Recommended Artisans"
      actionLabel="Explore" onAction={()=>router.push('/explore')}/>
    <Async state={st}>{list.length?list.map((a:any,i:number)=><ArtisanCard key={a.uid||a.id||i} item={a} onPress={()=>router.push({pathname:'/artisan',params:{id:a.uid||a.id}})}/>)
      :<Empty title="No artisans yet" sub="Artisans will appear here as they join."/>}</Async>
    <SectionHead title="How Artiva protects you"/>
    <View style={s.card}><Text style={s.h3}>{t('Protected payment, step by step')}</Text>
      <Text style={s.sub}>{t('1. Post your job or book a fixed-price service.')}</Text>
      <Text style={s.sub}>{t('2. Pay through Artiva. Your payment is held safely, not sent straight to the artisan.')}</Text>
      <Text style={s.sub}>{t('3. Confirm the job is done and payment is released. Open a dispute before release if it is not.')}</Text>
      <Btn ghost title="How it works" onPress={()=>router.push('/how-it-works' as any)}/></View>
    <SectionHead title="More on Artiva" actionLabel="All features" onAction={()=>router.push('/all-features' as any)}/>
    <MenuRow icon="pricetags-outline" title="Fixed-price services" sub="Catalogue with upfront prices" onPress={()=>router.push('/catalogue')}/>
    <MenuRow icon="sparkles-outline" title="Describe your problem" sub="AI job helper drafts your post" onPress={()=>router.push('/job-helper')}/>
    <MenuRow icon="shield-checkmark-outline" title="Guarantee" sub="How Artiva protects your job" onPress={()=>router.push('/guarantee')}/>
    <MenuRow icon="construct-outline" title="Become an artisan" sub="Fees, requirements and sign up" onPress={()=>router.push('/become-artisan' as any)}/>
    <MenuRow icon="business-outline" title="Artiva for business" sub="Properties, team and approvals" onPress={()=>router.push('/organizations')}/>
    <MenuRow icon="help-circle-outline" title="Help centre" onPress={()=>router.push('/help')}/>
    <MenuRow icon="grid-outline" title="All features" sub="Everything on the website, in the app" onPress={()=>router.push('/all-features' as any)}/>
  </Page>;
}
