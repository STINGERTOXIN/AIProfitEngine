// Isolated observation of the unchanged handler. No production logger or authorization.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequestPost} from '../functions/api/customer/login/request.js';
import {createSyntheticGate,classifyLookup,classifyInsert} from './phase9g-stage-trace-fixture.mjs';

const origin='https://aiprofitengine.ai',email='pilot@example.invalid',ip='192.0.2.42';
const privateFailure='synthetic private error detail';
const request=()=>new Request(origin+'/api/customer/login/request',{
 method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify({email})
});
const cases=[
 ['eligible', ['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started','insert_one','provider_started','provider_finished'],1,1],
 ['zero', ['lookup_started','lookup_zero'],0,0],
 ['multiple', ['lookup_started','lookup_multiple'],0,0],
 ['malformed', ['lookup_started','lookup_invalid_shape'],0,0],
 ['lookup_failure', ['lookup_started','failed_at_lookup_started'],0,0],
 ['invalid_id', ['lookup_started','lookup_one','account_id_invalid'],0,0],
 ['token_failure', ['lookup_started','lookup_one','token_started','failed_at_token_started'],0,0],
 ['hash_failure', ['lookup_started','lookup_one','token_started','token_ready','hash_started','failed_at_hash_started'],0,0],
 ['insert_failure', ['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started','failed_at_insert_started'],0,0],
 ['insert_zero', ['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started','insert_zero'],0,0],
 ['insert_unexpected', ['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started','insert_unexpected'],0,0],
 ['provider_failure', ['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started','insert_one','provider_started','failed_at_provider_started'],1,1]
];
for(const [scenario,expected,challenges,deliveries] of cases){
 test('unchanged handler / synthetic observation: '+scenario,async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL);");
  for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql']){
   db.exec(readFileSync(new URL('../docs/'+name,import.meta.url),'utf8'));
  }
  db.exec("INSERT INTO ape_businesses(id,status) VALUES(9001,'approved'),(9002,'approved');");
  if(scenario!=='zero')db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,?,'active')").run(email);
  if(scenario==='multiple')db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(2,9002,?,'active')").run(email);
  const events=[],logs=[],tasks=[];let providerCalls=0;
  const trace=createSyntheticGate({enabled:true,startsAt:0,expiresAt:1000,now:()=>500,sink:e=>events.push(e)}).claim();
  const adapter={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {
   first:async()=>stmt.get(...args)??null,
   all:async()=>{
    trace('lookup_started');
    if(scenario==='lookup_failure'){trace('failed_at_lookup_started');throw Error(privateFailure);}
    let rows=stmt.all(...args);
    if(scenario==='malformed')rows=null;
    if(scenario==='invalid_id')rows=[{...rows[0],id:'invalid'}];
    trace(classifyLookup(rows));
    if(Array.isArray(rows)&&rows.length===1&&(!Number.isSafeInteger(rows[0].id)||rows[0].id<1))trace('account_id_invalid');
    return {results:rows};
   },
   run:async()=>{
    trace('insert_started');
    if(scenario==='insert_failure'){trace('failed_at_insert_started');throw Error(privateFailure);}
    const changes=scenario==='insert_zero'?0:scenario==='insert_unexpected'?2:Number(stmt.run(...args).changes);
    trace(classifyInsert(changes));return {meta:{changes}};
   }
  };}};}};
  const random=crypto.getRandomValues.bind(crypto),digest=crypto.subtle.digest.bind(crypto.subtle);
  t.mock.method(crypto,'getRandomValues',array=>{
   trace('token_started');
   if(scenario==='token_failure'){trace('failed_at_token_started');throw Error(privateFailure);}
   const value=random(array);trace('token_ready');return value;
  });
  t.mock.method(crypto.subtle,'digest',async(...args)=>{
   trace('hash_started');
   if(scenario==='hash_failure'){trace('failed_at_hash_started');throw Error(privateFailure);}
   const value=await digest(...args);trace('hash_ready');return value;
  });
  t.mock.method(console,'info',(...args)=>logs.push(args.join(' ')));
  t.mock.method(console,'error',(...args)=>logs.push(args.join(' ')));
  t.mock.method(globalThis,'fetch',async(url,options)=>{
   trace('provider_started');providerCalls++;
   assert.equal(url,'https://api.resend.com/emails');
   assert.deepEqual(JSON.parse(options.body).to,[email]);
   if(scenario==='provider_failure'){trace('failed_at_provider_started');throw Error(privateFailure);}
   trace('provider_finished');return new Response(null,{status:200});
  });
  const env={DB:adapter,CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),RESEND_API_KEY:'synthetic-only',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'false'};
  const response=await onRequestPost({request:request(),env,waitUntil:p=>tasks.push(p)});
  assert.equal(response.status,202);assert.deepEqual(await response.json(),{ok:true});
  assert.equal(tasks.length,1);await Promise.all(tasks);
  assert.deepEqual(events.map(e=>e.stage),expected);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').get().n,challenges);
  assert.equal(providerCalls,deliveries);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ape_login_rate_limits').get().n,3);
  const output=JSON.stringify({events,logs});
  for(const value of [email,ip,privateFailure,env.RESEND_API_KEY,env.LOGIN_RATE_LIMIT_SECRET])assert.ok(!output.includes(value));
  assert.ok(!/[a-f0-9]{64}/.test(output));
 });
}
