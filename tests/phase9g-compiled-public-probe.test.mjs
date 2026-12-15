import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname} from 'node:path';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare-prod-profile';
const path=process.env.APE_PHASE9G_PUBLIC_BUNDLE;
assert.ok(path);
test('production-profile compiled public route: normal mail mock; authorized probe strictly no mail',{timeout:35000},async()=>{
 const origin='https://aiprofitengine.ai',secret='b'.repeat(64),email='phase9g@example.invalid';
 let deliveries=0,unexpected=0;
 const mf=new Miniflare(convertV4MiniflareOptions({modules:true,modulesRoot:dirname(path),scriptPath:path,compatibilityDate:'2026-11-08',d1Databases:['DB','CUSTOMER_STAGE_TRACE_DB'],serviceBindings:{ASSETS:()=>new Response(null,{status:404})},bindings:{CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),RESEND_API_KEY:'synthetic-only',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_STAGE_TRACE_ENABLED:'true',CUSTOMER_STAGE_TRACE_SECRET:secret,CUSTOMER_STAGE_TRACE_ACCOUNT_ID:'1'},outboundService:async request=>{
  if(request.method==='POST'&&request.url==='https://api.resend.com/emails'&&request.headers.get('Authorization')==='Bearer synthetic-only'&&(await request.json()).to?.[0]===email){deliveries++;return Response.json({});}
  unexpected++;return new Response(null,{status:403});
 },cf:false}));
 try{
 const db=await mf.getD1Database('DB'),store=await mf.getD1Database('CUSTOMER_STAGE_TRACE_DB');
 const apply=async(binding,sql)=>{for(const statement of sql.replace(/^\s*--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean))await binding.prepare(statement).run()};
 await db.prepare("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)").run();
 for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql'])await apply(db,readFileSync(new URL('../docs/'+name,import.meta.url),'utf8'));
 await db.prepare("INSERT INTO ape_businesses VALUES(9001,'approved')").run();
 await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,?,'active')").bind(email).run();
 await apply(store,readFileSync(new URL('./fixtures/phase9g-trace-store.sql',import.meta.url),'utf8'));
 const now=Date.now();await store.prepare("INSERT INTO ape_stage_trace_gate VALUES(1,'ape-stage-only-v1','armed',?,?,NULL)").bind(now-1000,now+60000).run();
 const post=async header=>{const res=await mf.dispatchFetch(origin+'/api/customer/login/request',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.42',...(header?{'X-APE-Stage-Probe':header}:{})},body:JSON.stringify({email})});assert.equal(res.status,202);assert.deepEqual(await res.json(),{ok:true})};
 const count=async()=>(await db.prepare('SELECT COUNT(*) n FROM ape_customer_login_challenges').first()).n;
 const guard=()=>store.prepare('SELECT state FROM ape_stage_trace_gate').first();
 await post(null);
 let deadline=Date.now()+10000;while(Date.now()<deadline&&(deliveries!==1||await count()!==1))await sleep(50);
 assert.equal(deliveries,1);assert.equal(await count(),1);assert.equal((await guard()).state,'armed');
 await post('c'.repeat(64));assert.equal(await count(),1);assert.equal((await guard()).state,'armed');
 await post(secret);
 let stages=[];deadline=Date.now()+10000;
 while(Date.now()<deadline){stages=(await store.prepare('SELECT stage FROM ape_stage_trace_events ORDER BY seq').all()).results.map(r=>r.stage);if(stages.at(-1)==='provider_suppressed')break;await sleep(50);}
 assert.deepEqual(stages,['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started','insert_one','challenge_ready','provider_suppressed']);
 assert.equal(await count(),2);assert.equal((await guard()).state,'claimed');assert.equal(deliveries,1);assert.equal(unexpected,0);
 await post(secret);assert.equal(await count(),2);assert.equal(deliveries,1);
 }finally{await mf.dispose();}
});
