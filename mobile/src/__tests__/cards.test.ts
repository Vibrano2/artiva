import {test} from 'node:test';
import assert from 'node:assert';
import {C} from '../lib/theme.ts';
import {statusLabel,statusTone,ratingOf,distanceText,areaText,priceKoboOf,durationText,stockText,progressOf,quoteVsBudget,starsText,errorKind,fmtDate} from '../lib/cards.ts';

test('palette follows mockup, brand yellow kept',()=>{
  assert.equal(C.gold,'#F5B700');
  assert.equal(C.darker,'#06151F');
  assert.equal(C.dark,'#06151F');
  assert.equal(C.teal,'#147A84');
  assert.equal(C.bg,'#F4F8F8');
  assert.equal(C.ink,'#0E3B40');
  assert.equal(C.card,'#FFFFFF');
});
test('status label and tone',()=>{
  assert.equal(statusLabel('pending_approval'),'Pending Approval');
  assert.equal(statusTone('completed'),'green');
  assert.equal(statusTone('cancelled'),'red');
  assert.equal(statusTone('pending'),'gold');
  assert.equal(statusTone('open'),'gold');
  assert.equal(statusTone('whatever'),'muted');
});
test('rating honest: zero or missing is null, capped at 5',()=>{
  assert.equal(ratingOf({rating:0}),null);
  assert.equal(ratingOf({}),null);
  assert.equal(ratingOf({average_rating:4.6}),4.6);
  assert.equal(ratingOf({rating:9}),5);
});
test('distance only from real distance fields, area fallback separate',()=>{
  assert.equal(distanceText({city:'Abuja'}),'');
  assert.equal(distanceText({distance_km:2.34}),'2.3 km away');
  assert.equal(distanceText({distance_m:450}),'450 m away');
  assert.equal(areaText({location:{area:'Life Camp',city:'Abuja'}}),'Life Camp, Abuja');
});
test('price, duration, stock formatters',()=>{
  assert.equal(priceKoboOf({base_price_kobo:850000}),850000);
  assert.equal(priceKoboOf({budget:15000}),1500000);
  assert.equal(priceKoboOf({}),null);
  assert.equal(durationText({duration_minutes:90}),'1 hr 30 min');
  assert.equal(durationText({}),'');
  assert.equal(stockText({stock_status:'unknown'}),'Stock unknown');
  assert.equal(stockText({}),'Stock unknown');
  assert.equal(stockText({stock_status:'in_stock'}),'In stock');
});
test('progress and quote vs budget',()=>{
  assert.equal(progressOf({lessons_completed:3,lessons_total:4}),75);
  assert.equal(progressOf({}),null);
  assert.equal(progressOf({status:'completed'}),100);
  assert.equal(quoteVsBudget(1100000,1000000),'10% above budget');
  assert.equal(quoteVsBudget(900000,1000000),'10% below budget');
  assert.equal(quoteVsBudget(null,1000000),'');
});
test('stars, dates, error kinds',()=>{
  assert.equal(starsText(4),'★★★★☆');
  assert.equal(starsText(0),'');
  assert.match(fmtDate('2026-12-31T10:00:00Z'),/31 Dec 2026/);
  assert.equal(fmtDate('not a date'),'');
  assert.equal(errorKind({status:401}),'session');
  assert.equal(errorKind({status:503}),'server');
  assert.equal(errorKind(new Error('Network request failed')),'offline');
});
