import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequestPost} from '../functions/api/customer/login/request.js';
const origin='https://aiprofitengine.ai',secret='b'.repeat(64),email='phase9g@example.invalid';
const adapter=db=>({prepare(sql){const stmt=db.prepare(sql);return{bind(...args){return{first:async()=>stmt.get(...args),all:async()=>({results:stmt.all(...args)}),run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})}}}}});
for(const [name,header,patch,expected,mail,guard,stage,outcome] of [
 ['normal',null,{},1,1,'armed',null],
 ['disabled',secret,{CUSTOMER_STAGE_TRACE_ENABLED:'false'},0,0,'armed',null],
 ['wrong key','c'.repeat(64),{},0,0,'armed',null,'secret_mismatch'],
 ['missing target',secret,{CUSTOMER_STAGE_TRACE_ACCOUNT_ID:undefined},0,0,'armed',null],
 ['wrong target',secret,{CUSTOMER_STAGE_TRACE_ACCOUNT_ID:'2'},0,0,'claimed','account_outside_scope','claimed'],
 ['armed no mail',secret,{},1,0,'claimed','provider_suppressed','claimed'],
 ['missing trace DB',secret,{CUSTOMER_STAGE_TRACE_DB:undefined},0,0,'armed',null,'binding_unavailable'],
 ['malformed header','invalid-private-value',{},0,0,'armed',null,'probe_header_invalid'],
 ['malformed configured secret',secret,{CUSTOMER_STAGE_TRACE_SECRET:'private-invalid-value'},0,0,'armed',null,'configured_secret_invalid'],
 ['store failure',secret,{CUSTOMER_STAGE_TRACE_DB:{prepare(){throw Error('private storage details')}}},0,0,'armed',null,'gate_store_error']
]){
 test('public route controlled no-email probe: '+name,async t=>{
  const db=new DatabaseSync(':memory:'),store=new DatabaseSync(':memory:');t.after(()=>{db.close();store.close()});
  db.exec("PRAGMA foreign_keys=ON;CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)");
  for(const file of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql'])db.exec(readFileSync(new URL('../docs/'+file,import.meta.url),'utf8'));
  db.exec("INSERT INTO ape_businesses VALUES(9001,'approved');INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,'phase9g@example.invalid','active')");
  store.exec(readFileSync(new URL('./fixtures/phase9g-trace-store.sql',import.meta.url),'utf8'));
  const now=Date.now();store.prepare("INSERT INTO ape_stage_trace_gate VALUES(1,'ape-stage-only-v1','armed',?,?,NULL)").run(now-1000,now+60000);
  const logs=[],tasks=[];let calls=0;
  t.mock.method(console,'info',(...args)=>logs.push(args.join(' ')));
  t.mock.method(console,'error',(...args)=>logs.push(args.join(' ')));
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls++;assert.equal(url,'https://api.resend.com/emails');assert.deepEqual(JSON.parse(options.body).to,[email]);return new Response(null,{status:200})});
  const env={DB:adapter(db),CUSTOMER_STAGE_TRACE_DB:adapter(store),CUSTOMER_STAGE_TRACE_ENABLED:'true',CUSTOMER_STAGE_TRACE_SECRET:secret,CUSTOMER_STAGE_TRACE_ACCOUNT_ID:'1',CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),RESEND_API_KEY:'synthetic-only',RESEND_FROM_EMAIL:'sender@example.invalid',...patch};
  const req=()=>new Request(origin+'/api/customer/login/request',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...(header?{'X-APE-Stage-Probe':header}:{})},body:JSON.stringify({email})});
  const invoke=async()=>{const response=await onRequestPost({request:req(),env,waitUntil:p=>tasks.push(p)});assert.equal(response.status,202);assert.deepEqual(await response.json(),{ok:true});for(let i=0;i<tasks.length;i++)await tasks[i];};
  await invoke();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_customer_login_challenges').get().n,expected);
  assert.equal(calls,mail);assert.equal(store.prepare('SELECT state FROM ape_stage_trace_gate').get().state,guard);
  const stages=store.prepare('SELECT stage FROM ape_stage_trace_events ORDER BY seq').all().map(r=>r.stage);
  if(stage)assert.equal(stages.at(-1),stage);else assert.deepEqual(stages,[]);
  assert.deepEqual(logs.filter(v=>v.startsWith('Customer stage probe outcome: ')),outcome?['Customer stage probe outcome: '+outcome]:[]);
  if(name==='armed no mail'){await invoke();assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_customer_login_challenges').get().n,1);assert.equal(calls,0);}
  assert.ok(!JSON.stringify({logs,stages}).includes(email));assert.ok(!JSON.stringify({logs,stages}).includes(secret));assert.ok(!JSON.stringify({logs,stages}).includes('private'));
 });
}
