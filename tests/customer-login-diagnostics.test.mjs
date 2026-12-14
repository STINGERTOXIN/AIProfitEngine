import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequestPost} from '../functions/api/customer/login/request.js';

const origin='https://aiprofitengine.ai';
const email='synthetic@example.invalid';
const ip='192.0.2.42';
const request=()=>new Request(origin+'/api/customer/login/request',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify({email})});

for(const [name,options,expected] of [
 ['accepted',{},'provider_accepted'],
 ['unknown',{rows:[]},'account_not_unique_or_ineligible'],
 ['ambiguous',{rows:[{id:1,email},{id:2,email}]},'account_not_unique_or_ineligible'],
 ['lookup failure',{lookupFailure:true},'failed_at_lookup_started'],
 ['challenge failure',{challengeFailure:true},'failed_at_challenge_started'],
 ['challenge denied',{changes:0},'challenge_not_issued'],
 ['provider rejection',{providerStatus:400},'provider_rejected'],
 ['transport failure',{transportFailure:true},'transport_failure'],
 ['disabled diagnostics',{flag:'false'},null],
]){
 test('diagnostic '+name,async t=>{
  const events=[],tasks=[],calls=[];
  const rows=options.rows??[{id:1,email}];
  const adapter={prepare(sql){return {bind(...args){return {
   first:async()=>({attempts:1}),
   all:async()=>{calls.push('lookup');if(options.lookupFailure)throw Error('private lookup detail '+email);return {results:rows};},
   run:async()=>{calls.push('challenge');if(options.challengeFailure)throw Error('private challenge detail');return {meta:{changes:options.changes??1}};}
  };}};}};
  t.mock.method(console,'info',(...args)=>events.push(args));
  t.mock.method(console,'error',(...args)=>events.push(args));
  t.mock.method(globalThis,'fetch',async()=>{calls.push('provider');if(options.transportFailure)throw Error('private provider detail');return new Response(null,{status:options.providerStatus??200});});
  const env={DB:adapter,CUSTOMER_LOGIN_ENABLED:'true',LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),ONBOARDING_ORIGIN:origin,RESEND_API_KEY:'synthetic-secret',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:options.flag??'true'};
  const result=await onRequestPost({request:request(),env,waitUntil:p=>tasks.push(p)});
  assert.equal(result.status,202);
  assert.deepEqual(await result.json(),{ok:true});
  assert.equal(tasks.length,1);
  await Promise.all(tasks);
  const diagnostic=events.flat().filter(x=>typeof x==='string'&&x.startsWith('Customer login diagnostic: '));
  assert.ok(!JSON.stringify(events).includes(email));
  assert.ok(!JSON.stringify(events).includes(ip));
  assert.ok(!JSON.stringify(events).includes('synthetic-secret'));
  assert.ok(!JSON.stringify(events).includes('private'));
  assert.ok(!/[a-f0-9]{64}/.test(JSON.stringify(events)));
  if(expected){
   const parsed=diagnostic.map(e=>e.match(/^Customer login diagnostic: ([a-f0-9-]{36}) ([a-z_]+)$/));
   assert.ok(parsed.every(Boolean));
   assert.equal(new Set(parsed.map(m=>m[1])).size,1);
   const stages=parsed.map(m=>m[2]);
   assert.ok(stages.includes('schedule'));
   assert.ok(stages.includes('scheduled'));
   assert.ok(stages.includes('background_started'));
   assert.ok(stages.includes(expected));
  }else assert.equal(diagnostic.length,0);
  if(['unknown','ambiguous','lookup failure'].includes(name))assert.deepEqual(calls,['lookup']);
  if(['challenge failure','challenge denied'].includes(name))assert.deepEqual(calls,['lookup','challenge']);
  if(['accepted','provider rejection','transport failure','disabled diagnostics'].includes(name))assert.deepEqual(calls,['lookup','challenge','provider']);
 });
}
test('202 response is not dependent on account lookup completion',async t=>{
 let resolveLookup;
 const pendingLookup=new Promise(resolve=>{resolveLookup=resolve;});
 const tasks=[];
 t.mock.method(console,'info',()=>{});
 const env={DB:{prepare(){return {bind(){return {first:async()=>({attempts:1}),all:()=>pendingLookup};}};}},CUSTOMER_LOGIN_ENABLED:'true',LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),ONBOARDING_ORIGIN:origin,CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'true'};
 try{
  const result=await onRequestPost({request:request(),env,waitUntil:p=>tasks.push(p)});
  assert.equal(result.status,202);
  assert.equal(tasks.length,1);
 }finally{resolveLookup({results:[]});await Promise.all(tasks);}
});
