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
