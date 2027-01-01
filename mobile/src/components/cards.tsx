import React from 'react';
import {View,Text,Pressable,Image} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {C,pick,naira} from '../lib/theme';
import {s,DemoBadge,StatusChip,MetaRow} from './ui';
import {isDemoItem,isVerifiedArtisan} from '../lib/rules';
import {t} from '../lib/i18n';
import {ratingOf,reviewCountOf,jobsDoneOf,distanceText,areaText,priceKoboOf,durationText,stockText,progressOf,quoteVsBudget,starsText,fmtDate,fmtDateTime,statusLabel,num} from '../lib/cards';

function Shell({item,onPress,label,children}:any){
  return <Pressable accessibilityRole={onPress?'button':undefined} accessibilityLabel={label}
    onPress={onPress} style={[s.card,{gap:8}]}>{children}</Pressable>;
}
function Head({title,item,img,right}:any){
  return <View style={[s.row,{alignItems:'flex-start'}]}>
    {img?<Image source={{uri:String(img)}} style={{width:52,height:52,borderRadius:26,backgroundColor:C.tealSoft}}/>:null}
    <View style={{flex:1,gap:3}}>
      <View style={[s.row,{gap:8,flexWrap:'wrap'}]}>
        <Text style={{fontWeight:'800',color:C.ink,fontSize:16,flexShrink:1}}>{String(title)}</Text>
        <DemoBadge item={item}/>
        {isVerifiedArtisan(item)?<Ionicons name="checkmark-circle" size={17} color={C.teal}/>:null}
      </View>
    </View>
    {right}
  </View>;
}
function DemoNote({item}:any){
  return isDemoItem(item)?<Text style={{color:C.amber,fontSize:12,fontWeight:'700'}}>{t('Demo listing for testing. Not a verified artisan.')}</Text>:null;
}
export function ArtisanCard({item,onPress}:any){
  const name=pick(item,['name','displayName','fullName'],'Artisan');
  const rating=ratingOf(item); const reviews=reviewCountOf(item); const jobs=jobsDoneOf(item);
  const dist=distanceText(item); const area=areaText(item);
  const hourly=num(item?.hourly_rate??item?.hourlyRate);
  return <Shell item={item} onPress={onPress} label={String(name)}>
    <Head title={name} item={item} img={pick(item,['avatar_url','avatarUrl','photoUrl','photo'],'')}
      right={onPress?<Ionicons name="chevron-forward" size={18} color={C.muted}/>:null}/>
    <MetaRow icon="construct-outline" text={[pick(item,['trade','category'],''),isVerifiedArtisan(item)?t('Verified'):''].filter(Boolean).join(' · ')}/>
    {rating!=null
      ?<MetaRow icon="star" strong text={`${rating.toFixed(1)}${reviews!=null?` (${reviews} ${t('reviews')})`:''}${jobs!=null&&jobs>0?` · ${jobs} ${t('jobs done')}`:''}`}/>
      :<MetaRow icon="star-outline" text={`${t('No reviews yet')}${jobs!=null&&jobs>0?` · ${jobs} ${t('jobs done')}`:''}`}/>}
    <MetaRow icon="location-outline" text={dist||area}/>
    {hourly!=null&&hourly>0?<MetaRow icon="cash-outline" strong text={`${naira(Math.round(hourly*100))} / ${t('hour')}`}/>:null}
    {item?.is_available||item?.available?<StatusChip status="available" label={t('Available now')}/>:null}
    <DemoNote item={item}/>
  </Shell>;
}
export function ServiceCard({item,onPress}:any){
  const title=pick(item,['title','name'],'Service');
  const price=priceKoboOf(item); const cities=item?.cities||item?.service_cities||item?.areas;
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} img={pick(item,['image_url','imageUrl','image'],'')}
      right={price!=null?<Text style={{fontWeight:'900',color:C.tealDeep,fontSize:16}}>{naira(price)}</Text>:null}/>
    <MetaRow icon="construct-outline" text={pick(item,['trade','category'],'')}/>
    {item?.description?<Text style={s.sub} numberOfLines={2}>{String(item.description)}</Text>:null}
    <MetaRow icon="time-outline" text={durationText(item)}/>
    <MetaRow icon="location-outline" text={Array.isArray(cities)?cities.join(', '):areaText(item)}/>
    {item?.is_example||item?.isExample?<StatusChip status="example" label={t('Example price')}/>:null}
    <DemoNote item={item}/>
  </Shell>;
}
export function BookingCard({item,onPress}:any){
  const title=pick(item,['title','trade'],'Booking');
  const budget=priceKoboOf(item);
  const when=item?.scheduled_at||item?.scheduledAt||item?.scheduled_date||item?.date||item?.created_at||item?.createdAt;
  const artisan=pick(item.artisan||item,['artisan_name','artisanName','assigned_artisan_name'],'');
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} right={<StatusChip status={item?.status}/>}/>
    <MetaRow icon="construct-outline" text={pick(item,['trade','category'],'')}/>
    <MetaRow icon="calendar-outline" text={fmtDateTime(when)}/>
    <MetaRow icon="person-outline" text={artisan}/>
    <MetaRow icon="location-outline" text={areaText(item)}/>
    {budget!=null?<MetaRow icon="cash-outline" strong text={`${t('Budget')} ${naira(budget)}`}/>:null}
    <DemoNote item={item}/>
  </Shell>;
}
export function QuoteCard({item,budgetKobo,onPress,children}:any){
  const artisan=item?.artisan||item;
  const name=pick(artisan,['artisanName','artisan_name','name'],'Artisan');
  const price=priceKoboOf(item); const rating=ratingOf(artisan);
  return <Shell item={artisan} onPress={onPress} label={String(name)}>
    <Head title={name} item={artisan} right={price!=null?<Text style={{fontWeight:'900',color:C.tealDeep,fontSize:16}}>{naira(price)}</Text>:null}/>
    {rating!=null?<MetaRow icon="star" strong text={rating.toFixed(1)}/>:<MetaRow icon="star-outline" text={t('No reviews yet')}/>}
    <MetaRow icon="scale-outline" text={t(quoteVsBudget(price,budgetKobo??priceKoboOf({budget:item?.budget??item?.job_budget})))}/>
    <MetaRow icon="time-outline" text={durationText(item)}/>
    {item?.message?<Text style={s.sub} numberOfLines={3}>{String(item.message)}</Text>:null}
    {item?.status?<StatusChip status={item.status}/>:null}
    <DemoNote item={artisan}/>
    {children}
  </Shell>;
}
const NOTIF_ICONS:any={quote:'document-text-outline',payment:'cash-outline',job:'briefcase-outline',message:'chatbubble-outline',dispute:'alert-circle-outline',review:'star-outline',wallet:'wallet-outline',verification:'shield-checkmark-outline'};
export function NotificationCard({item,onPress}:any){
  const title=pick(item,['title','subject'],'Notification');
  const unread=item?.read===false||item?.is_read===false||item?.unread===true;
  const icon=NOTIF_ICONS[String(item?.type||'').toLowerCase().split('_')[0]]||'notifications-outline';
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <View style={[s.row,{alignItems:'flex-start'}]}>
      <View style={{width:42,height:42,borderRadius:12,backgroundColor:unread?C.gold:C.tealSoft,alignItems:'center',justifyContent:'center'}}>
        <Ionicons name={icon} size={21} color={unread?C.ink:C.tealDeep}/></View>
      <View style={{flex:1,gap:3}}>
        <Text style={{fontWeight:unread?'900':'700',color:C.ink}}>{String(title)}</Text>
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
    <Head title={name} item={item} right={<Text style={{color:C.gold,fontSize:15}}>{starsText(rating)}</Text>}/>
    {pick(item,['comment','review','body','text'])?<Text style={s.sub}>{String(pick(item,['comment','review','body','text']))}</Text>:null}
    <MetaRow icon="calendar-outline" text={fmtDate(item?.created_at||item?.createdAt||item?.date)}/>
    {item?.job_title?<MetaRow icon="briefcase-outline" text={String(item.job_title)}/>:null}
    {item?.artisan_response?.text?<Text style={[s.sub,{borderLeftWidth:3,borderLeftColor:C.gold,paddingLeft:8}]}>
      {t('Artisan response')}: {String(item.artisan_response.text)}</Text>:null}
  </Shell>;
}
export function DisputeCard({item,onPress}:any){
  const title=pick(item,['reason','title'],'Dispute');
  const amount=priceKoboOf(item);
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} right={<StatusChip status={item?.status}/>}/>
    {pick(item,['description','detail'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['description','detail']))}</Text>:null}
    {amount!=null&&amount>0?<MetaRow icon="cash-outline" strong text={`${t('Amount held')} ${naira(amount)}`}/>:null}
    <MetaRow icon="calendar-outline" text={fmtDate(item?.created_at||item?.createdAt)}/>
    {item?.reference?<MetaRow icon="pricetag-outline" text={String(item.reference)}/>:null}
  </Shell>;
}
export function TicketCard({item,onPress}:any){
  const title=pick(item,['subject','title'],t('Support ticket'));
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} right={<StatusChip status={item?.status}/>}/>
    {item?.reference?<MetaRow icon="pricetag-outline" text={String(item.reference)}/>:null}
    <MetaRow icon="calendar-outline" text={fmtDate(item?.updated_at||item?.updatedAt||item?.created_at||item?.createdAt)}/>
    {pick(item,['last_message','message'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['last_message','message']))}</Text>:null}
  </Shell>;
}
export function HelpCard({item,onPress}:any){
  const title=pick(item,['title','question'],t('Help article'));
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} right={onPress?<Ionicons name="chevron-forward" size={18} color={C.muted}/>:null}/>
    <MetaRow icon="folder-outline" text={pick(item,['category'],'')}/>
    {pick(item,['summary','excerpt','body'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['summary','excerpt','body']))}</Text>:null}
  </Shell>;
}
export function AcademyCard({item,onPress}:any){
  const title=pick(item,['title','name'],'Module');
  const progress=progressOf(item);
  const lessons=num(item?.lessons_total??item?.total_lessons??item?.lesson_count??(Array.isArray(item?.lessons)?item.lessons.length:null));
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} right={progress!=null?<Text style={{fontWeight:'900',color:C.tealDeep}}>{progress}%</Text>:null}/>
    {item?.description?<Text style={s.sub} numberOfLines={2}>{String(item.description)}</Text>:null}
    {lessons!=null?<MetaRow icon="book-outline" text={`${lessons} ${t('lessons')}`}/>:null}
    {progress!=null?<View accessibilityLabel={`${t('Progress')} ${progress}%`} style={{height:8,borderRadius:4,backgroundColor:C.tealSoft}}>
      <View style={{height:8,borderRadius:4,width:`${progress}%`,backgroundColor:C.gold}}/></View>
      :<MetaRow icon="school-outline" text={t('Progress shows after you start')}/>}
    {item?.status?<StatusChip status={item.status}/>:null}
  </Shell>;
}
export function MaterialCard({item,onPress}:any){
  const title=pick(item,['name','title'],'Material');
  const price=num(item?.price);
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} right={price!=null?<Text style={{fontWeight:'900',color:C.tealDeep}}>{`₦${price.toLocaleString('en-NG')} / ${item?.unit||'unit'}`}</Text>:null}/>
    <MetaRow icon="construct-outline" text={[item?.category,item?.trade].filter(Boolean).join(' · ')}/>
    <StatusChip status={item?.stock_status||'unknown'} label={t(stockText(item))}/>
    <MetaRow icon="storefront-outline" text={[item?.supplier_name,item?.supplier_city].filter(Boolean).join(', ')}/>
    {item?.supplier_is_demo||item?.is_demo?<Text style={{color:C.amber,fontSize:12,fontWeight:'700'}}>{t('Demo supplier for testing.')}</Text>:null}
  </Shell>;
}
export function SupplierCard({item}:any){
  const title=pick(item,['name','title'],'Supplier');
  return <Shell item={item} label={String(title)}>
    <Head title={title} item={item}/>
    <MetaRow icon="location-outline" text={[item?.city,Array.isArray(item?.areas)?item.areas.join(', '):''].filter(Boolean).join(' · ')||t('Areas not listed')}/>
    {item?.is_demo?<Text style={{color:C.amber,fontSize:12,fontWeight:'700'}}>{t('Demo supplier for testing.')}</Text>:null}
  </Shell>;
}
export function OrgCard({item,onPress}:any){
  const title=pick(item,['name','title'],'Organisation');
  return <Shell item={item} onPress={onPress} label={String(title)}>
    <Head title={title} item={item} right={onPress?<Ionicons name="chevron-forward" size={18} color={C.muted}/>:null}/>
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
      <View style={{width:42,height:42,borderRadius:12,backgroundColor:C.tealSoft,alignItems:'center',justifyContent:'center'}}>
        <Ionicons name={credit?'arrow-down-circle-outline':'arrow-up-circle-outline'} size={22} color={C.tealDeep}/></View>
      <View style={{flex:1,gap:3}}>
        <Text style={{fontWeight:'800',color:C.ink}}>{t(title)}</Text>
        {pick(item,['reason','source','description'])?<Text style={s.sub} numberOfLines={2}>{String(pick(item,['reason','source','description']))}</Text>:null}
        <MetaRow icon="calendar-outline" text={fmtDateTime(item?.created_at||item?.createdAt||item?.date)}/>
      </View>
      <View style={{alignItems:'flex-end',gap:4}}>
        {amount!=null?<Text style={{fontWeight:'900',color:credit?C.green:C.ink}}>{credit?'+':'-'}{naira(Math.abs(amount))}</Text>:null}
        {item?.status?<StatusChip status={item.status}/>:null}
      </View>
    </View>
  </Shell>;
}
export function JobInboxCard({item,children}:any){
  const job=item?.job||item;
  const title=pick(job,['title','trade'],t('Job request'));
  const budget=priceKoboOf(job);
  return <Shell item={job} label={String(title)}>
    <Head title={title} item={job} right={<StatusChip status={item?.status||job?.status}/>}/>
    <MetaRow icon="construct-outline" text={pick(job,['trade','category'],'')}/>
    {job?.description?<Text style={s.sub} numberOfLines={3}>{String(job.description)}</Text>:null}
    <MetaRow icon="location-outline" text={areaText(job)}/>
    <MetaRow icon="calendar-outline" text={fmtDateTime(job?.scheduled_at||job?.scheduled_date||job?.created_at)}/>
    {budget!=null?<MetaRow icon="cash-outline" strong text={`${t('Client budget')} ${naira(budget)}`}/>:null}
    {item?.quote_deadline||job?.quote_deadline?<MetaRow icon="timer-outline" text={`${t('Quote deadline')} ${fmtDateTime(item?.quote_deadline||job?.quote_deadline)}`}/>:null}
    <DemoNote item={job}/>
    {children}
  </Shell>;
}
