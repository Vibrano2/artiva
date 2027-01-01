import {test} from 'node:test';
import assert from 'node:assert';
import {isDemoItem,isVerifiedArtisan,isPublicAuthMethod,normalizePhoneNG,otpRetryMessage,isValidFullName,splitFullName,quoteBounds,validateQuote,clientTotalKobo,sortQuotes,jobEditState,escrowHeld,parseLineItemsText,lineItemsTotalKobo,lineItemsProblem} from '../lib/rules.ts';

test('public auth is phone only',()=>{
  assert.equal(isPublicAuthMethod('phone'),true);
  assert.equal(isPublicAuthMethod('email'),false);
  assert.equal(isPublicAuthMethod('google'),false);
  assert.equal(isPublicAuthMethod('apple'),false);
});

test('DEMO records are never verified',()=>{
  assert.equal(isDemoItem({isDemo:true}),true);
  assert.equal(isDemoItem({is_demo:true}),true);
  assert.equal(isDemoItem({demo_artisan:true}),true);
  assert.equal(isDemoItem({is_example:true}),true);
  assert.equal(isDemoItem({verified:true}),false);
  assert.equal(isVerifiedArtisan({isDemo:true,verified:true}),false);
  assert.equal(isVerifiedArtisan({verified:true}),true);
  assert.equal(isVerifiedArtisan({}),false);
});

test('Nigerian phone normalization',()=>{
  assert.equal(normalizePhoneNG('0803 123 4567'),'+2348031234567');
  assert.equal(normalizePhoneNG('+2348031234567'),'+2348031234567');
  assert.equal(normalizePhoneNG('2348031234567'),'+2348031234567');
  assert.equal(normalizePhoneNG('8031234567'),'+2348031234567');
  assert.equal(normalizePhoneNG('12345'),null);
  assert.equal(normalizePhoneNG(''),null);
});

test('OTP retry message is generic and reveals no limit',()=>{
  for (const v of [1800,45,undefined]) {
    assert.equal(otpRetryMessage(v),'Too many requests. Please try again later.');
  }
});

test('quote bounds mirror backend 10% to 300%, minimum ₦500',()=>{
  assert.deepEqual(quoteBounds(20000),{min:2000,max:60000});
  assert.deepEqual(quoteBounds(1000),{min:500,max:3000});
  assert.equal(quoteBounds(0),null);
});

test('quote validation',()=>{
  assert.equal(validateQuote({price:'15000',message:'I can fix it today'},20000),null);
  assert.match(validateQuote({price:'100',message:'x'},20000)!,/between/);
  assert.match(validateQuote({price:'999999',message:'x'},20000)!,/between/);
  assert.match(validateQuote({price:'5000',message:'  '},20000)!,/message/);
  assert.match(validateQuote({price:'5000',message:'ok',durationMinutes:'10'},20000)!,/duration/);
  assert.match(validateQuote({price:'5000',message:'ok',earliestAvailability:'2020-01-01T09:00'},20000)!,/past/);
});

test('client total is price + ₦500 + 1% levy capped at ₦50,000',()=>{
  assert.equal(clientTotalKobo(2_000_000),2_000_000+50_000+20_000);
  assert.equal(clientTotalKobo(1_000_000_000),1_000_000_000+50_000+5_000_000);
  assert.equal(clientTotalKobo(0),null);
});

import {
  emptyPostJobDraft,feeBreakdownKobo,lagosDateTimeToUtc,lagosDateStr,
  validateSchedule,validateQuoteRound,validatePhotoSelection,
  validatePostJobStep,buildJobPayload,serializePostJobDraft,parsePostJobDraft,classifyPhotoUploadError,
} from '../lib/rules.ts';

const draftWith=(patch:any)=>({...emptyPostJobDraft(),
  title:'Leaking pipe repair',description:'Kitchen sink pipe is leaking.',
  city:'Abuja',area:'Life Camp',budget:'20000',...patch});

test('fee breakdown: budget + ₦500 + 1% levy capped at ₦50,000',()=>{
  assert.deepEqual(feeBreakdownKobo('20000'),
    {budgetKobo:2_000_000,platformFeeKobo:50_000,levyKobo:20_000,totalKobo:2_070_000});
  assert.equal(feeBreakdownKobo('10000000')!.levyKobo,5_000_000);
  assert.equal(feeBreakdownKobo('0'),null);
  assert.equal(feeBreakdownKobo('abc'),null);
});

test('Lagos date/time converts to UTC instant (UTC+1)',()=>{
  assert.equal(lagosDateTimeToUtc('2027-01-15','10:00')!.toISOString(),'2027-01-15T09:00:00.000Z');
  assert.equal(lagosDateTimeToUtc('2027-02-30','10:00'),null);
  assert.equal(lagosDateTimeToUtc('2027-01-15','24:00'),null);
  assert.equal(lagosDateStr(new Date('2026-12-31T23:30:00Z')),'2027-01-01');
});

test('schedule validation mirrors backend: past and 90-day horizon',()=>{
  const now=new Date('2026-12-31T21:00:00Z'); // 22:00 Lagos
  assert.equal(validateSchedule(draftWith({timing:'asap'}),now),null);
  assert.equal(validateSchedule(draftWith({timing:'scheduled',scheduledDate:'2027-01-02',scheduledTime:'10:00'}),now),null);
  assert.match(validateSchedule(draftWith({timing:'scheduled',scheduledDate:'2026-12-31',scheduledTime:'10:00'}),now)!,/past/);
  assert.match(validateSchedule(draftWith({timing:'scheduled',scheduledDate:'2027-06-01',scheduledTime:'10:00'}),now)!,/90 days/);
  assert.match(validateSchedule(draftWith({timing:'scheduled',scheduledDate:'',scheduledTime:'10:00'}),now)!,/Pick a date/);
  assert.match(validateSchedule(draftWith({durationMinutes:10}),now)!,/duration/);
});

test('quote round: 1-72h and closes 2h before scheduled slot',()=>{
  const now=new Date('2026-12-31T21:00:00Z');
  assert.equal(validateQuoteRound(draftWith({mode:'match'}),now),null);
  assert.equal(validateQuoteRound(draftWith({mode:'quotes',quoteDeadlineHours:24}),now),null);
  assert.match(validateQuoteRound(draftWith({mode:'quotes',quoteDeadlineHours:100}),now)!,/72/);
  // Slot tomorrow 10:00 Lagos, 24h deadline would close after slot minus 2h.
  assert.match(validateQuoteRound(draftWith({mode:'quotes',quoteDeadlineHours:24,
    timing:'scheduled',scheduledDate:'2027-01-01',scheduledTime:'10:00'}),now)!,/2 hours before/);
  assert.equal(validateQuoteRound(draftWith({mode:'quotes',quoteDeadlineHours:6,
    timing:'scheduled',scheduledDate:'2027-01-03',scheduledTime:'10:00'}),now),null);
});

test('photo guard: max 10, image types, 5MB',()=>{
  assert.equal(validatePhotoSelection(0,[{mimeType:'image/jpeg',fileSize:1000}]),null);
  assert.match(validatePhotoSelection(9,[{mimeType:'image/jpeg'},{mimeType:'image/png'}])!,/at most 10/);
  assert.match(validatePhotoSelection(0,[{mimeType:'image/gif'}])!,/JPG, PNG or WebP/);
  assert.match(validatePhotoSelection(0,[{mimeType:'image/jpeg',fileSize:6*1024*1024}])!,/5MB/);
});

test('post job step validation',()=>{
  const now=new Date('2026-12-31T21:00:00Z');
  assert.equal(validatePostJobStep(draftWith({}),2,now),null);
  assert.match(validatePostJobStep(draftWith({title:''}),0,now)!,/title/);
  assert.match(validatePostJobStep(draftWith({city:''}),1,now)!,/city/);
  assert.match(validatePostJobStep(draftWith({area:''}),1,now)!,/area/);
  assert.match(validatePostJobStep(draftWith({budget:'0'}),1,now)!,/budget|job value/);
  assert.match(validatePostJobStep(draftWith({budget:'200000000'}),1,now)!,/maximum/);
});

test('job payload: budget in naira, Lagos schedule fields, photo_ids only',()=>{
  const body=buildJobPayload(draftWith({mode:'quotes',quoteDeadlineHours:48,
    timing:'scheduled',scheduledDate:'2027-01-05',scheduledTime:'09:00',durationMinutes:240,
    address:'12 Example Street',
    photos:[{uri:'file:///tmp/a.jpg',name:'a.jpg',type:'image/jpeg'}]}));
  assert.equal(body.budget,20000);
  assert.equal(body.mode,'quotes');
  assert.equal(body.quote_deadline_hours,48);
  assert.equal(body.scheduled_date,'2027-01-05');
  assert.equal(body.scheduled_time,'09:00');
  assert.equal(body.duration_minutes,240);
  assert.deepEqual(body.location,{city:'Abuja',area:'Life Camp',address:'12 Example Street'});
  assert.equal('photos' in body,false);
  assert.equal('photo_ids' in body,false);
  const withPhotos=buildJobPayload(draftWith({}),['up1','up2','up1','']);
  assert.deepEqual(withPhotos.photo_ids,['up1','up2']);
  const asap=buildJobPayload(draftWith({}));
  assert.equal('scheduled_date' in asap,false);
  assert.equal('quote_deadline_hours' in asap,false);
});

test('draft serialize/parse round trip and tolerant fallback',()=>{
  const d=draftWith({mode:'quotes',timing:'scheduled',scheduledDate:'2027-01-05',
    photos:[{uri:'file:///tmp/a.jpg',name:'a.jpg',type:'image/jpeg',fileSize:10}]});
  assert.deepEqual(parsePostJobDraft(serializePostJobDraft(d)),d);
  assert.equal(parsePostJobDraft(null),null);
  assert.equal(parsePostJobDraft('not json'),null);
  assert.equal(parsePostJobDraft('{"draft":42}'),null);
});

test('photo upload error classification: not-live vs auth vs rate limit',()=>{
  assert.equal(classifyPhotoUploadError(404),'not_live');
  assert.equal(classifyPhotoUploadError(503),'not_live');
  assert.equal(classifyPhotoUploadError(401),'auth');
  assert.equal(classifyPhotoUploadError(429),'rate_limited');
  assert.equal(classifyPhotoUploadError(500),'failed');
  assert.equal(classifyPhotoUploadError(undefined),'failed');
});

import {messagePreview,unreadCount,formatChatListTime,formatVoiceDuration,conversationFromJob,conversationFromServerRow,sortConversations,filterConversations,groupMessagesByDay,containsContactDetails,parseLastSeen} from '../lib/rules.ts';

test('chat preview: text, own prefix, voice, deleted, truncation',()=>{
  assert.equal(messagePreview({text:'  Hello   there '}),'Hello there');
  assert.equal(messagePreview({text:'Hi',senderUid:'me'},'me'),'You: Hi');
  assert.equal(messagePreview({type:'voice',voice:{duration_seconds:65}}),'Voice note · 1:05');
  assert.equal(messagePreview({deleted:true,text:'secret'}),'Message deleted');
  assert.ok(messagePreview({text:'x'.repeat(120)}).length<=91);
  assert.equal(formatVoiceDuration(9),'0:09');
});

test('unread counts incoming only, honours last-seen over read flag',()=>{
  const msgs=[
    {senderUid:'them',created_at:'2026-12-31T10:00:00Z',read:false},
    {senderUid:'them',created_at:'2026-12-31T11:00:00Z',read:false},
    {senderUid:'me',created_at:'2026-12-31T12:00:00Z',read:false},
    {senderUid:'them',deleted:true,created_at:'2026-12-31T13:00:00Z',read:false},
  ];
  assert.equal(unreadCount(msgs,'me'),2);
  assert.equal(unreadCount(msgs,'me',new Date('2026-12-31T10:30:00Z').getTime()),1);
  assert.equal(unreadCount(msgs,'me',new Date('2026-12-31T14:00:00Z').getTime()),0);
});

test('chat list time: today clock, yesterday, weekday, date',()=>{
  const now=new Date(2026,11,31,15,0);
  assert.match(formatChatListTime(new Date(2026,11,31,9,5).getTime(),now),/9:05/);
  assert.equal(formatChatListTime(new Date(2026,11,30,9,5).getTime(),now),'Yesterday');
  assert.equal(formatChatListTime(new Date(2026,11,28,9,5).getTime(),now),'Mon');
  assert.match(formatChatListTime(new Date(2026,10,2,9,5).getTime(),now),/2 Nov/);
  assert.equal(formatChatListTime(0,now),'');
});

test('conversation derivation needs both participants and a side',()=>{
  const job={id:'j1',clientId:'me',artisanId:'art',title:'Fix tap',trade:'Plumbers',status:'accepted',demo_artisan:true};
  const c=conversationFromJob(job,[{senderUid:'art',text:'On my way',created_at:'2026-12-31T10:00:00Z'}],'me');
  assert.equal(c?.counterpartRole,'artisan');
  assert.equal(c?.preview,'On my way');
  assert.equal(c?.unread,1);
  assert.equal(conversationFromJob({...job,artisanId:null},[],'me'),null);
  assert.equal(conversationFromJob(job,[],'stranger'),null);
  const asArtisan=conversationFromJob(job,[],'art');
  assert.equal(asArtisan?.counterpartRole,'client');
  assert.equal(asArtisan?.hasMessages,false);
});

test('server conversation row mapping: unread, demo, typing, You prefix',()=>{
  const row={job_id:'j9',job:{id:'j9',title:'Fix tap',trade:'Plumbing',status:'matched',is_demo:true},
    counterpart:{uid:'art',role:'artisan',name:'Demo Artisan: Plumber',trade:'Plumbing',is_demo:true},
    last_message:{id:'m1',type:'text',preview:'On my way',sender_uid:'me',sender_role:'client',created_at:'2026-12-31T10:00:00Z'},
    unread_count:3,counterpart_typing:true,updated_at:'2026-12-31T10:00:00Z'};
  const c=conversationFromServerRow(row,'me');
  assert.equal(c?.preview,'You: On my way');
  assert.equal(c?.unread,3);
  assert.equal(c?.counterpartName,'Demo Artisan: Plumber');
  assert.equal(c?.counterpartTyping,true);
  assert.equal(c?.job.is_demo,true);
  assert.equal(conversationFromServerRow({job_id:'x'},'me'),null);
  const noMsg=conversationFromServerRow({...row,last_message:null,unread_count:0},'me');
  assert.equal(noMsg?.hasMessages,false);
  assert.equal(noMsg?.preview,'');
});

test('conversation sorting and filtering',()=>{
  const mk=(id:string,lastMs:number,unread:number,title:string):any=>({jobId:id,lastMs,unread,preview:'hello',job:{title,trade:'Plumbers',status:'accepted'},counterpartRole:'artisan',counterpartId:'a',hasMessages:true});
  const list=[mk('old',1000,5,'Old job'),mk('new',3000,0,'Fix tap'),mk('mid',2000,1,'Paint wall')];
  assert.deepEqual(sortConversations(list).map(c=>c.jobId),['new','mid','old']);
  assert.deepEqual(filterConversations(list,'','unread').map(c=>c.jobId),['old','mid']);
  assert.deepEqual(filterConversations(list,'tap','all').map(c=>c.jobId),['new']);
  assert.deepEqual(filterConversations(list,'plumbers','all').length,3);
});

test('messages group by day with honest labels',()=>{
  const now=new Date(2026,11,31,15,0);
  const groups=groupMessagesByDay([
    {text:'b',created_at:new Date(2026,11,31,9,0).toISOString()},
    {text:'a',created_at:new Date(2026,11,30,9,0).toISOString()},
    {text:'c',created_at:new Date(2026,11,31,10,0).toISOString()},
  ],now);
  assert.deepEqual(groups.map(g=>g.label),['Yesterday','Today']);
  assert.deepEqual(groups[1].items.map((m:any)=>m.text),['b','c']);
});

test('contact details detection warns, plain text passes',()=>{
  assert.equal(containsContactDetails('Call me on 0803 123 4567'),true);
  assert.equal(containsContactDetails('mail me at a@b.com'),true);
  assert.equal(containsContactDetails('see https://example.com'),true);
  assert.equal(containsContactDetails('I will arrive at 4pm, budget is fine'),false);
});

test('last-seen parse is tolerant',()=>{
  assert.deepEqual(parseLastSeen('{"j1":123,"j2":"x"}'),{j1:123});
  assert.deepEqual(parseLastSeen('not json'),{});
  assert.deepEqual(parseLastSeen(null),{});
});

// Batch 3: tabs + tracking
import {
  TAB_ROUTES, badgeLabel, TRACKING_STEPS, trackingView,
  haversineKm, etaEstimate, isFreshLocation, jobDestination, formatDistanceKm,
} from '../lib/rules.ts';

test('tab bar matches mockup: Home Messages Post Bookings Profile, no Search tab', () => {
  assert.deepEqual(TAB_ROUTES.map((r) => r.title),
    ['Home', 'Messages', 'Post', 'Bookings', 'Profile']);
  assert.ok(!TAB_ROUTES.some((r) => r.name === 'search'));
});

test('messages badge caps at 99+ and hides at zero', () => {
  assert.equal(badgeLabel(0), undefined);
  assert.equal(badgeLabel(-3), undefined);
  assert.equal(badgeLabel('x'), undefined);
  assert.equal(badgeLabel(1), '1');
  assert.equal(badgeLabel(99), '99');
  assert.equal(badgeLabel(100), '99+');
  assert.equal(badgeLabel(5000), '99+');
});

test('tracking stepper: booked only before artisan moves', () => {
  const v = trackingView({ status: 'matched', tracking_state: 'awaiting_departure', created_at: '2026-12-31T10:00:00Z' }, {});
  assert.deepEqual(v.steps.map((s) => s.label), [...TRACKING_STEPS]);
  assert.equal(v.currentIndex, 0);
  assert.equal(v.steps[0].state, 'current');
  assert.equal(v.steps[0].at, '2026-12-31T10:00:00.000Z');
  assert.equal(v.steps[1].at, null);
});

test('tracking stepper: en route, arrived, work started from real fields', () => {
  const enRoute = trackingView({ status: 'matched', tracking_state: 'en_route' }, {});
  assert.equal(enRoute.currentIndex, 1);
  const arrived = trackingView(
    { status: 'in_progress', tracking_state: 'arrived' },
    { arrival: { confirmed: true, arrived_at: '2026-12-31T12:00:00Z' } },
  );
  assert.equal(arrived.currentIndex, 2);
  assert.equal(arrived.steps[2].at, '2026-12-31T12:00:00.000Z');
  const working = trackingView(
    { status: 'in_progress', tracking_state: 'arrived', progress_status: 'work_started' }, {},
  );
  assert.equal(working.currentIndex, 3);
  const done = trackingView(
    { status: 'completed', completed_at: '2026-12-31T15:00:00Z' }, {},
  );
  assert.equal(done.currentIndex, 4);
  assert.ok(done.steps.every((s) => s.state === 'done'));
});

test('tracking stepper: cancelled and disputed flagged, no fake progress', () => {
  const v = trackingView({ status: 'cancelled', tracking_state: 'awaiting_departure' }, {});
  assert.equal(v.cancelled, true);
  assert.equal(v.currentIndex, 0);
  assert.equal(trackingView({ status: 'disputed' }, {}).disputed, true);
});

test('ETA only from real coordinates, haversine distance', () => {
  const lagos = { lat: 6.5244, lng: 3.3792 };
  const ikeja = { lat: 6.6018, lng: 3.3515 };
  const km = haversineKm(lagos, ikeja);
  assert.ok(km > 8 && km < 10, `expected ~9km got ${km}`);
  const eta = etaEstimate(lagos, ikeja);
  assert.ok(eta && eta.minutes >= 15 && eta.minutes <= 30);
  assert.equal(etaEstimate(lagos, null), null);
  assert.equal(etaEstimate({ lat: 0, lng: 0 }, ikeja), null);
  assert.equal(etaEstimate({ lat: 999, lng: 3 }, ikeja), null);
  assert.equal(formatDistanceKm(0.42), '400 m');
  assert.equal(formatDistanceKm(2.34), '2.3 km');
});

test('destination coords only when job carries them, never from city text', () => {
  assert.equal(jobDestination({ location: { city: 'Abuja', area: 'Life Camp' } }), null);
  assert.equal(jobDestination({ location: 'Life Camp, Abuja' }), null);
  assert.deepEqual(jobDestination({ location: { lat: 9.07, lng: 7.48, city: 'Abuja' } }),
    { lat: 9.07, lng: 7.48 });
});

test('live location freshness: stale or expired never shows', () => {
  const now = new Date('2026-12-31T12:00:00Z');
  const base = { lat: 9.07, lng: 7.48 };
  assert.equal(isFreshLocation({ ...base, at: '2026-12-31T11:58:00Z' }, now), true);
  assert.equal(isFreshLocation({ ...base, at: '2026-12-31T11:40:00Z' }, now), false);
  assert.equal(isFreshLocation({ ...base, at: '2026-12-31T11:59:00Z', expires_at: '2026-12-31T11:59:30Z' }, now), false);
  assert.equal(isFreshLocation(null, now), false);
  assert.equal(isFreshLocation({ ...base }, now), false);
});

test('customer core: quote compare sorts, missing data last',()=>{
  const qs=[{id:'a',price_kobo:2000000,artisan:{reputation_score:4.9},estimated_duration_minutes:60,earliest_availability:'2027-01-03T09:00:00Z'},
    {id:'b',price_kobo:1500000,artisan:{},estimated_duration_minutes:null,earliest_availability:null},
    {id:'c',price_kobo:1800000,artisan:{reputation_score:4.2},estimated_duration_minutes:30,earliest_availability:'2027-01-02T09:00:00Z'}];
  assert.deepEqual(sortQuotes(qs,'Lowest price').map(q=>q.id),['b','c','a']);
  assert.deepEqual(sortQuotes(qs,'Top rated').map(q=>q.id),['a','c','b']);
  assert.deepEqual(sortQuotes(qs,'Fastest').map(q=>q.id),['c','a','b']);
  assert.deepEqual(sortQuotes(qs,'Earliest available').map(q=>q.id),['c','a','b']);
});
test('customer core: job edit state mirrors backend money locks',()=>{
  assert.deepEqual(jobEditState({client_id:'u1',status:'open',escrow_status:'unfunded'},'u1'),{editable:true,budgetEditable:true});
  assert.deepEqual(jobEditState({client_id:'u1',status:'matched',escrow_status:'unfunded',accepted_quote_id:'q1'},'u1'),{editable:true,budgetEditable:false});
  assert.equal(jobEditState({client_id:'u1',status:'in_progress',escrow_status:'HELD'},'u1').editable,false);
  assert.equal(jobEditState({client_id:'u2',status:'open',escrow_status:'unfunded'},'u1').editable,false);
  assert.equal(escrowHeld({escrow_status:'HELD'}),true);
  assert.equal(escrowHeld({escrow_status:'unfunded'}),false);
});
test('batch8: quote line items parse and must sum to price',()=>{
  const ok=parseLineItemsText('Labour | 7000\nPipe | 2 | 1500');
  assert.equal(ok.error,null);
  assert.equal(lineItemsTotalKobo(ok.items),1000000);
  assert.equal(lineItemsProblem('Labour | 7000\nPipe | 2 | 1500',10000),null);
  assert.match(lineItemsProblem('Labour | 9000',10000)||'',/add up/);
  assert.equal(lineItemsProblem('',10000),null);
  assert.match(parseLineItemsText('Labour | x | 7000').error||'',/Quantity/);
});

test('sign-up full name is compulsory: two words, min 3 characters',()=>{
  assert.equal(isValidFullName('Adaeze Okafor'),true);
  assert.equal(isValidFullName('  Adaeze   Okafor  '),true);
  assert.equal(isValidFullName('Adaeze'),false);
  assert.equal(isValidFullName(''),false);
  assert.equal(isValidFullName('   '),false);
  assert.equal(isValidFullName('A B'),false);
  assert.equal(isValidFullName('Al Bo'),true);
  assert.deepEqual(splitFullName('Adaeze Chiamaka Okafor'),{first_name:'Adaeze',last_name:'Chiamaka Okafor'});
});
