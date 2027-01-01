import React from 'react';
import {View,Text,Pressable,Image} from 'react-native';
import {BrandIcon} from './brand-icons';
import {C,F,R,SHADOW_SOFT,SHADOW_LIFT,pick,naira} from '../lib/theme';
import {s,DemoBadge,StatusChip,MetaRow,AvatarRing,IconTile,StatPill,tradeIcon,usePressStyle} from './ui';
import {isDemoItem,isVerifiedArtisan} from '../lib/rules';
import {t} from '../lib/i18n';
import {ratingOf,reviewCountOf,jobsDoneOf,distanceText,areaText,priceKoboOf,durationText,stockText,progressOf,quoteVsBudget,starsText,fmtDate,fmtDateTime,statusLabel,num} from '../lib/cards';

// Premium cards (Part A). Same exports/props as before, plus
// CoverArtisanCard. The DEMO badge shows only on artisan cards and the
// artisan profile; demo artisans are never shown as verified.
// ratings/jobs/area render only from real fields, never invented.

function Shell({item,onPress,label,children,accent}:any){
  const press=usePressStyle();
  return <View style={{borderRadius:R.card,...SHADOW_SOFT}}>
    <Pressable accessibilityRole={onPress?'button':undefined} accessibilityLabel={label}
      onPress={onPress}
      style={({pressed}:any)=>[s.card,{gap:9,padding:18,...SHADOW_LIFT},onPress&&press({pressed})]}>
      {accent?<View style={{position:'absolute',top:0,left:18,right:18,height:4,borderBottomLeftRadius:4,borderBottomRightRadius:4,backgroundColor:accent}}/>:null}
      {children}</Pressable></View>;
}
function Head({title,item,img,right,icon,showDemoBadge}:any){
  const demo=!!showDemoBadge&&isDemoItem(item); const verified=!isDemoItem(item)&&isVerifiedArtisan(item);
  return <View style={[s.row,{alignItems:'flex-start'}]}>
    {img||icon
      ? (img
        ? <AvatarRing name={title} uri={img} size={54} verified={verified} demo={demo}/>
        : <IconTile icon={icon} seed={title} size={54} radius={17}/>)
      : null}
    <View style={{flex:1,gap:3}}>
      <View style={[s.row,{gap:8,flexWrap:'wrap'}]}>
        <Text style={{fontFamily:F.extra,fontWeight:'800',color:C.ink,fontSize:16,lineHeight:21,flexShrink:1}}>{String(title)}</Text>
        {showDemoBadge?<DemoBadge item={item}/>:null}
        {verified?<View style={{flexDirection:'row',alignItems:'center',gap:3,backgroundColor:C.tealSoft,borderRadius:999,paddingHorizontal:8,paddingVertical:3}}>
          <BrandIcon name="shield-checkmark" size={12} color={C.tealDark}/>
          <Text style={{color:C.tealDark,fontFamily:F.extra,fontWeight:'800',fontSize:10.5}}>{t('Verified')}</Text></View>:null}
      </View>
    </View>
    {right}
  </View>;
}
function PricePill({text}:any){
  if(!text) return null;
  return <View style={{backgroundColor:C.yellowSoft,borderRadius:999,paddingHorizontal:11,paddingVertical:6}}>
    <Text style={{fontFamily:F.extra,fontWeight:'900',color:C.ink,fontSize:14.5}}>{text}</Text></View>;
}
function Chevron(){
  return <View style={{width:28,height:28,borderRadius:14,backgroundColor:C.tealMist,alignItems:'center',justifyContent:'center'}}>
    <BrandIcon name="chevron-forward" size={16} color={C.tealDark}/></View>;
}
export function ArtisanCard({item,onPress}:any){
  const name=pick(item,['name','displayName','fullName'],'Artisan');
  const rating=ratingOf(item); const jobs=jobsDoneOf(item);
  const dist=distanceText(item); const area=areaText(item);
  const hourly=num(item?.hourly_rate??item?.hourlyRate);
  const trade=pick(item,['trade','category'],'');
  return <Shell item={item} onPress={onPress} label={String(name)}>
    <Head title={name} item={item} showDemoBadge img={pick(item,['avatar_url','avatarUrl','photoUrl','photo'],'')}
      right={onPress?<Chevron/>:null}/>
    <MetaRow icon={tradeIcon(trade)} text={trade}/>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>
      <StatPill tone={rating!=null?'yellow':'light'} icon={rating!=null?'star':'star-outline'}
        value={rating!=null?rating.toFixed(1):t('New')} label={rating!=null?`${reviewCountOf(item)??0} ${t('reviews')}`:t('No reviews yet')}/>
      {jobs!=null&&jobs>0?<StatPill tone="teal" icon="briefcase-outline" value={jobs} label={t('jobs done')}/>:null}
      {dist||area?<StatPill icon="location-outline" value={dist||area} label={dist?t('away'):t('area')}/>:null}
    </View>
    {hourly!=null&&hourly>0?<MetaRow icon="cash-outline" strong text={`${naira(Math.round(hourly*100))} / ${t('hour')}`}/>:null}
    {item?.is_available||item?.available?<StatusChip status="available" label={t('Available now')}/>:null}
  </Shell>;
}

// Cover variant for featured/home rails: dark teal cover band (real cover
// photo when the record has one, solid brand pattern otherwise), avatar
// overlapping the band, rating/jobs/area as stat pills.
export function CoverArtisanCard({item,onPress,style}:any){
  const press=usePressStyle();
  const name=pick(item,['name','displayName','fullName'],'Artisan');
  const trade=pick(item,['trade','category'],'');
  const cover=pick(item,['cover_url','coverUrl','cover_image','banner_url','bannerUrl'],'');
  const avatar=pick(item,['avatar_url','avatarUrl','photoUrl','photo'],'');
  const rating=ratingOf(item); const reviews=reviewCountOf(item); const jobs=jobsDoneOf(item);
  const dist=distanceText(item); const area=areaText(item);
  const hourly=num(item?.hourly_rate??item?.hourlyRate);
  const demo=isDemoItem(item); const verified=!demo&&isVerifiedArtisan(item);
  return <View style={[{borderRadius:R.hero,...SHADOW_SOFT},style]}>
    <Pressable accessibilityRole={onPress?'button':undefined} accessibilityLabel={String(name)} onPress={onPress}
      style={({pressed}:any)=>[{backgroundColor:C.card,borderRadius:R.hero,borderWidth:1,borderColor:C.lineSoft,overflow:'hidden',...SHADOW_LIFT},onPress&&press({pressed})]}>
      <View style={{height:104,backgroundColor:C.heroTeal,overflow:'hidden'}}>
        {cover
          ? <Image source={{uri:String(cover),cache:'force-cache'}} accessibilityLabel={String(name)} style={{width:'100%',height:'100%'}} resizeMode="cover"/>
          : <>
              <View pointerEvents="none" style={{position:'absolute',width:190,height:190,borderRadius:95,backgroundColor:C.darkTeal,right:-60,top:-100}}/>
              <View pointerEvents="none" style={{position:'absolute',width:120,height:120,borderRadius:60,borderWidth:15,borderColor:C.heroRing,right:26,bottom:-72,opacity:.6}}/>
              <View pointerEvents="none" style={{position:'absolute',width:44,height:44,borderRadius:22,backgroundColor:C.heroDot,left:64,top:-20}}/>
              <View pointerEvents="none" style={{position:'absolute',right:22,top:20}}>
                <BrandIcon name={tradeIcon(trade)} size={34} color={C.tealRing}/></View>
            </>}
        <View style={{position:'absolute',left:16,top:14,flexDirection:'row',gap:7,alignItems:'center'}}>
          {trade?<View style={{backgroundColor:C.yellow,borderRadius:999,paddingHorizontal:11,paddingVertical:5,flexDirection:'row',gap:5,alignItems:'center'}}>
            <BrandIcon name={tradeIcon(trade)} size={13} color={C.ink}/>
            <Text style={{color:C.ink,fontFamily:F.extra,fontWeight:'800',fontSize:11.5}}>{String(trade)}</Text></View>:null}
          <DemoBadge item={item}/>
        </View>
        {item?.is_available||item?.available
          ? <View style={{position:'absolute',right:14,bottom:12}}><StatusChip status="available" label={t('Available now')}/></View>:null}
      </View>
      <View style={{paddingHorizontal:18,paddingBottom:18,gap:8}}>
        <View style={[s.row,{alignItems:'flex-end',marginTop:-34}]}>
          <AvatarRing name={name} uri={avatar||undefined} size={72} verified={verified} demo={demo}/>
          <View style={{flex:1}}/>
          {hourly!=null&&hourly>0?<PricePill text={`${naira(Math.round(hourly*100))} / ${t('hour')}`}/>:null}
          {onPress?<Chevron/>:null}
        </View>
        <View style={[s.row,{gap:8,flexWrap:'wrap'}]}>
          <Text style={{fontFamily:F.headingBold,fontWeight:'700',color:C.ink,fontSize:19,lineHeight:24,flexShrink:1}}>{String(name)}</Text>
          {verified?<View style={{flexDirection:'row',alignItems:'center',gap:3,backgroundColor:C.tealSoft,borderRadius:999,paddingHorizontal:8,paddingVertical:3}}>
            <BrandIcon name="shield-checkmark" size={12} color={C.tealDark}/>
            <Text style={{color:C.tealDark,fontFamily:F.extra,fontWeight:'800',fontSize:10.5}}>{t('Verified')}</Text></View>:null}
        </View>
        <View style={{width:42,height:4,borderRadius:2,backgroundColor:C.yellow}}/>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:7}}>
          <StatPill tone={rating!=null?'yellow':'light'} icon={rating!=null?'star':'star-outline'}
            value={rating!=null?rating.toFixed(1):t('New')} label={rating!=null?`${reviews??0} ${t('reviews')}`:t('No reviews yet')}/>
          {jobs!=null&&jobs>0?<StatPill tone="teal" icon="briefcase-outline" value={jobs} label={t('jobs done')}/>:null}
          {dist||area?<StatPill icon="location-outline" value={dist||area} label={dist?t('away'):t('area')}/>:null}
        </View>
          </View>
    </Pressable></View>;
}

export function ServiceCard({item,onPress}:any){
  const title=pick(item,['title','name'],'Service');
  const price=priceKoboOf(item); const cities=item?.cities||item?.service_cities||item?.areas;
  const img=pick(item,['image_url','imageUrl','image'],'');
  return <Shell item={item} onPress={onPress} label={String(title)} accent={C.teal}>
    <Head title={title} item={item} img={img} icon={img?undefined:tradeIcon(pick(item,['trade','category'],''))}
      right={price!=null?<PricePill text={naira(price)}/>:null}/>
    <MetaRow icon="construct-outline" text={pick(item,['trade','category'],'')}/>
    {item?.description?<Text style={s.sub} numberOfLines={2}>{String(item.description)}</Text>:null}
    <MetaRow icon="time-outline" text={durationText(item)}/>
    <MetaRow icon="location-outline" text={Array.isArray(cities)?cities.join(', '):areaText(item)}/>
  </Shell>;
}
export function BookingCard({item,onPress}:any){
  const title=pick(item,['title','trade'],'Booking');
  const budget=priceKoboOf(item);
  const when=item?.scheduled_at||item?.scheduledAt||item?.scheduled_date||item?.date||item?.created_at||item?.createdAt;
  const artisan=pick(item.artisan||item,['artisan_name','artisanName','assigned_artisan_name'],'');
  return <Shell item={item} onPress={onPress} label={String(title)} accent={C.yellow}>
    <Head title={title} item={item} icon={tradeIcon(pick(item,['trade','category'],''))} right={<StatusChip status={item?.status}/>}/>
    <MetaRow icon="construct-outline" text={pick(item,['trade','category'],'')}/>
    <MetaRow icon="calendar-outline" text={fmtDateTime(when)}/>
    <MetaRow icon="person-outline" text={artisan}/>
    <MetaRow icon="location-outline" text={areaText(item)}/>
    {budget!=null?<MetaRow icon="cash-outline" strong text={`${t('Budget')} ${naira(budget)}`}/>:null}
  </Shell>;
}
export function QuoteCard({item,budgetKobo,onPress,children}:any){
  const artisan=item?.artisan||item;
  const name=pick(artisan,['artisanName','artisan_name','name'],'Artisan');
  const price=priceKoboOf(item); const rating=ratingOf(artisan);
  return <Shell item={artisan} onPress={onPress} label={String(name)}>
    <Head title={name} item={artisan} img={pick(artisan,['avatar_url','avatarUrl','photoUrl','photo'],'')}
      right={price!=null?<PricePill text={naira(price)}/>:null}/>
    {rating!=null?<MetaRow icon="star" strong text={rating.toFixed(1)}/>:<MetaRow icon="star-outline" text={t('No reviews yet')}/>}
    <MetaRow icon="scale-outline" text={t(quoteVsBudget(price,budgetKobo??priceKoboOf({budget:item?.budget??item?.job_budget})))}/>
    <MetaRow icon="time-outline" text={durationText(item)}/>
    {item?.message?<Text style={s.sub} numberOfLines={3}>{String(item.message)}</Text>:null}
    {item?.status?<StatusChip status={item.status}/>:null}
    {children}
  </Shell>;
}
const NOTIF_ICONS:any={quote:'document-text-outline',payment:'cash-outline',job:'briefcase-outline',message:'chatbubble-outline',dispute:'alert-circle-outline',review:'star-outline',wallet:'wallet-outline',verification:'shield-checkmark-outline'};
export function NotificationCard({item,onPress}:any){
  const title=pick(item,['title','subject'],'Notification');
  const unread=item?.read===false||item?.is_read===false||item?.unread===true;
  const icon=NOTIF_ICONS[String(item?.type||'').toLowerCase().split('_')[0]]||'notifications-outline';
  return <Shell item={item} onPress={onPress} label={String(title)} accent={unread?C.yellow:undefined}>
    <View style={[s.row,{alignItems:'flex-start'}]}>
      <View style={{width:46,height:46,borderRadius:15,backgroundColor:unread?C.yellow:C.tealSoft,alignItems:'center',justifyContent:'center'}}>
        <BrandIcon name={icon} size={22} color={unread?C.ink:C.tealDeep}/></View>
      <View style={{flex:1,gap:3}}>
        <Text style={{fontFamily:F.extra,fontWeight:unread?'900':'700',color:C.ink,fontSize:15}}>{String(title)}</Text>
        {pick(item,['body','message','description'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['body','message','description']))}</Text>:null}
        <MetaRow icon="time-outline" text={fmtDateTime(item?.created_at||item?.createdAt||item?.timestamp)}/>
      </View>
      {unread?<StatusChip status="unread" label={t('Unread')}/>:null}
    </View>
  </Shell>;
}
export function ReviewCard({item,onPress}:any){
  const name=pick(item,['reviewer_name','client_name','name','author'],'Client');
  const rating=num(item?.rating??item?.stars);
  return <Shell item={item} onPress={onPress} label={String(name)}>
    <Head title={name} item={item} img={pick(item,['avatar_url','avatarUrl','photoUrl','photo'],'')}
      right={<View style={{backgroundColor:C.yellowSoft,borderRadius:999,paddingHorizontal:10,paddingVertical:5}}>
        <Text style={{color:C.ink,fontSize:13,fontFamily:F.extra,fontWeight:'800'}}>{starsText(rating)}</Text></View>}/>
    {pick(item,['comment','review','body','text'])?<Text style={s.sub}>{String(pick(item,['comment','review','body','text']))}</Text>:null}
    <MetaRow icon="calendar-outline" text={fmtDate(item?.created_at||item?.createdAt||item?.date)}/>
    {item?.job_title?<MetaRow icon="briefcase-outline" text={String(item.job_title)}/>:null}
    {item?.artisan_response?.text?<View style={{borderLeftWidth:4,borderLeftColor:C.yellow,backgroundColor:C.yellowMist,borderRadius:10,paddingHorizontal:12,paddingVertical:9}}>
      <Text style={s.sub}><Text style={{fontFamily:F.bold,fontWeight:'700',color:C.ink}}>{t('Artisan response')}: </Text>{String(item.artisan_response.text)}</Text></View>:null}
  </Shell>;
}
export function DisputeCard({item,onPress}:any){
  const title=pick(item,['reason','title'],'Dispute');
  const amount=priceKoboOf(item);
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} icon="alert-circle-outline" right={<StatusChip status={item?.status}/>}/>
    {pick(item,['description','detail'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['description','detail']))}</Text>:null}
    {amount!=null&&amount>0?<MetaRow icon="cash-outline" strong text={`${t('Amount held')} ${naira(amount)}`}/>:null}
    <MetaRow icon="calendar-outline" text={fmtDate(item?.created_at||item?.createdAt)}/>
    {item?.reference?<MetaRow icon="pricetag-outline" text={String(item.reference)}/>:null}
  </Shell>;
}
export function TicketCard({item,onPress}:any){
  const title=pick(item,['subject','title'],t('Support ticket'));
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} icon="help-buoy-outline" right={<StatusChip status={item?.status}/>}/>
    {item?.reference?<MetaRow icon="pricetag-outline" text={String(item.reference)}/>:null}
    <MetaRow icon="calendar-outline" text={fmtDate(item?.updated_at||item?.updatedAt||item?.created_at||item?.createdAt)}/>
    {pick(item,['last_message','message'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['last_message','message']))}</Text>:null}
  </Shell>;
}
export function HelpCard({item,onPress}:any){
  const title=pick(item,['title','question'],t('Help article'));
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} icon="book-outline" right={onPress?<Chevron/>:null}/>
    <MetaRow icon="folder-outline" text={pick(item,['category'],'')}/>
    {pick(item,['summary','excerpt','body'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['summary','excerpt','body']))}</Text>:null}
  </Shell>;
}
export function AcademyCard({item,onPress}:any){
  const title=pick(item,['title','name'],'Module');
  const progress=progressOf(item);
  const lessons=num(item?.lessons_total??item?.total_lessons??item?.lesson_count??(Array.isArray(item?.lessons)?item.lessons.length:null));
  return <Shell item={item} onPress={onPress} label={String(title)} accent={C.teal}>
    <Head title={title} item={item} icon="school-outline"
      right={progress!=null?<PricePill text={`${progress}%`}/>:null}/>
    {item?.description?<Text style={s.sub} numberOfLines={2}>{String(item.description)}</Text>:null}
    {lessons!=null?<MetaRow icon="book-outline" text={`${lessons} ${t('lessons')}`}/>:null}
    {progress!=null?<View accessibilityLabel={`${t('Progress')} ${progress}%`} style={{height:10,borderRadius:5,backgroundColor:C.tealSoft,overflow:'hidden'}}>
      <View style={{height:10,borderRadius:5,width:`${progress}%`,backgroundColor:C.yellow}}/></View>
      :<MetaRow icon="school-outline" text={t('Progress shows after you start')}/>}
    {item?.status?<StatusChip status={item.status}/>:null}
  </Shell>;
}
export function MaterialCard({item,onPress}:any){
  const title=pick(item,['name','title'],'Material');
  const price=num(item?.price);
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} icon="cube-outline"
      right={price!=null?<PricePill text={`₦${price.toLocaleString('en-NG')} / ${item?.unit||'unit'}`}/>:null}/>
    <MetaRow icon="construct-outline" text={[item?.category,item?.trade].filter(Boolean).join(' · ')}/>
    <StatusChip status={item?.stock_status||'unknown'} label={t(stockText(item))}/>
    <MetaRow icon="storefront-outline" text={[item?.supplier_name,item?.supplier_city].filter(Boolean).join(', ')}/>
  </Shell>;
}
export function SupplierCard({item}:any){
  const title=pick(item,['name','title'],'Supplier');
  return <Shell item={item} label={String(title)}>
    <Head title={title} item={item} icon="storefront-outline"/>
    <MetaRow icon="location-outline" text={[item?.city,Array.isArray(item?.areas)?item.areas.join(', '):''].filter(Boolean).join(' · ')||t('Areas not listed')}/>
  </Shell>;
}
export function OrgCard({item,onPress}:any){
  const title=pick(item,['name','title'],'Organisation');
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} icon="business-outline" right={onPress?<Chevron/>:null}/>
    <MetaRow icon="business-outline" text={[statusLabel(item?.type),item?.city].filter(Boolean).join(' · ')}/>
    {item?.my_role?<StatusChip status={item.my_role} label={`${t('Your role')}: ${statusLabel(item.my_role)}`}/>:null}
    {num(item?.member_count)!=null?<MetaRow icon="people-outline" text={`${item.member_count} ${t('members')}`}/>:null}
    {num(item?.property_count)!=null?<MetaRow icon="home-outline" text={`${item.property_count} ${t('properties')}`}/>:null}
  </Shell>;
}
export function TransactionCard({item}:any){
  const title=statusLabel(item?.type||item?.title||'Transaction');
  const amount=num(item?.amount_kobo??item?.amountKobo);
  const credit=/credit|deposit|refund|referral|promo|earning|release/i.test(String(item?.type||''));
  return <Shell item={item} label={title}>
    <View style={[s.row,{alignItems:'flex-start'}]}>
      <View style={{width:46,height:46,borderRadius:15,backgroundColor:credit?C.yellowSoft:C.tealSoft,alignItems:'center',justifyContent:'center'}}>
        <BrandIcon name={credit?'arrow-down-circle-outline':'arrow-up-circle-outline'} size={23} color={credit?C.ink:C.tealDeep}/></View>
      <View style={{flex:1,gap:3}}>
        <Text style={{fontFamily:F.extra,fontWeight:'800',color:C.ink,fontSize:15}}>{t(title)}</Text>
        {pick(item,['reason','source','description'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['reason','source','description']))}</Text>:null}
        <MetaRow icon="calendar-outline" text={fmtDateTime(item?.created_at||item?.createdAt||item?.date)}/>
      </View>
      <View style={{alignItems:'flex-end',gap:5}}>
        {amount!=null?<Text style={{fontFamily:F.extra,fontWeight:'900',color:credit?C.green:C.ink,fontSize:15}}>{credit?'+':'-'}{naira(Math.abs(amount))}</Text>:null}
        {item?.status?<StatusChip status={item.status}/>:null}
      </View>
    </View>
  </Shell>;
}
export function JobInboxCard({item,children}:any){
  const job=item?.job||item;
  const title=pick(job,['title','trade'],t('Job request'));
  const budget=priceKoboOf(job);
  return <Shell item={job} label={String(title)} accent={C.yellow}>
    <Head title={title} item={job} icon={tradeIcon(pick(job,['trade','category'],''))} right={<StatusChip status={item?.status||job?.status}/>}/>
    <MetaRow icon="construct-outline" text={pick(job,['trade','category'],'')}/>
    {job?.description?<Text style={s.sub} numberOfLines={3}>{String(job.description)}</Text>:null}
    <MetaRow icon="location-outline" text={areaText(job)}/>
    <MetaRow icon="calendar-outline" text={fmtDateTime(job?.scheduled_at||job?.scheduled_date||job?.created_at)}/>
    {budget!=null?<MetaRow icon="cash-outline" strong text={`${t('Client budget')} ${naira(budget)}`}/>:null}
    {item?.quote_deadline||job?.quote_deadline?<MetaRow icon="timer-outline" text={`${t('Quote deadline')} ${fmtDateTime(item?.quote_deadline||job?.quote_deadline)}`}/>:null}
    {children}
  </Shell>;
}
