import {test} from 'node:test';
import assert from 'node:assert';
import {isDemoItem,isVerifiedArtisan,isPublicAuthMethod,normalizePhoneNG,otpRetryMessage,quoteBounds,validateQuote,clientTotalKobo} from '../lib/rules.ts';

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

test('OTP retry message surfaces retry_after',()=>{
  assert.match(otpRetryMessage(1800),/30 minutes/);
  assert.match(otpRetryMessage(45),/1 minute\./);
  assert.match(otpRetryMessage(undefined),/wait/);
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
