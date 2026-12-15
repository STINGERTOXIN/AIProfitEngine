import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname} from 'node:path';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Miniflare,createFetchMock} from 'miniflare';

const origin='https://aiprofitengine.ai';
const email='pilot@example.invalid';
const normalBundle=process.env.APE_PAGES_TEST_BUNDLE;
const productionProfileBundle=process.env.APE_PAGES_PROD_PROFILE_BUNDLE;
assert.ok(normalBundle,'Requires a local Wrangler Pages-generated bundle');
assert.ok(productionProfileBundle,'Requires local bundle compiled for the observed production compatibility date');
const count=async(db)=>(await db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').first()).n;

for(const [profile,diagnostics,compatibilityDate,extraAccounts] of [
 ['existing isolated profile','true','2026-01-01',false],
 ['observed production runtime profile','false','2026-11-08',true]
]) {
 test('compiled Pages routing and background sign-in pipeline: '+profile,{timeout:30000},async()=>{
 const bundle=extraAccounts?productionProfileBundle:normalBundle;
 const runtime=extraAccounts?await import('miniflare-prod-profile'):{Miniflare,createFetchMock};
 const mock=extraAccounts?null:createFetchMock();
 let simulated=0,unexpected=0;
 if(mock){mock.disableNetConnect();mock.get('https://api.resend.com').intercept({method:'POST',path:'/emails'}).reply(200,'{}');}
 // Miniflare 5 replaces fetchMock with outboundService. Never forward a request.
 const outboundService=async request=>{
  if(request.url==='https://api.resend.com/emails'&&request.method==='POST'&&request.headers.get('Authorization')==='Bearer synthetic-only-not-a-real-key'){
   const body=await request.json();
   if(body.to?.length===1&&body.to[0]===email){simulated++;return Response.json({});}
  }
  unexpected++;return new Response(null,{status:403});
 };
 const options={
  modules:true,modulesRoot:dirname(bundle),scriptPath:bundle,
  ...(extraAccounts?{}:{modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}]}),
  compatibilityDate,d1Databases:['DB'],
  serviceBindings:{ASSETS:()=>new Response(null,{status:404})},
  bindings:{CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),
   RESEND_API_KEY:'synthetic-only-not-a-real-key',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:diagnostics},
  ...(mock?{fetchMock:mock}:{outboundService}),cf:false
 };
 // The v5 constructor requires the converted worker manifest.
 const mf=new runtime.Miniflare(extraAccounts?runtime.convertV4MiniflareOptions(options):options);
 try{
  const db=await mf.getD1Database('DB');
  await db.prepare("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)").run();
  for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql']){
   const sql=readFileSync(new URL('../docs/'+name,import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
   for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO ape_businesses(id,status) VALUES(9001,'approved')").run();
  await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,?,'active')").bind(email).run();
  // Model a nonempty production-like database with synthetic-only distractor accounts.
  if(extraAccounts)for(let i=2;i<=20;i++){
   await db.prepare("INSERT INTO ape_businesses(id,status) VALUES(?,?)").bind(9000+i,i%2?'approved':'pending').run();
   await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(?,?,?,?)").bind(i,9000+i,'synthetic-'+i+'@example.invalid',i%2?'disabled':'active').run();
  }
  const url=origin+'/api/customer/login/request';
  // Local dispatch only. Check deployed route shape without sending an email.
  const get=await mf.dispatchFetch(url);
  assert.equal(get.status,405);
  assert.equal(await count(db),0);
  const post=await mf.dispatchFetch(url,{method:'POST',
   headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.42'},body:JSON.stringify({email:extraAccounts?email.toUpperCase():email})});
  assert.equal(post.status,202);
  assert.deepEqual(await post.json(),{ok:true});
  const until=Date.now()+10000;
  while(Date.now()<until){
   if(await count(db)===1&&(mock?mock.pendingInterceptors().length===0:simulated===1))break;
   await sleep(50);
  }
  const rate=await db.prepare('SELECT COUNT(*) AS n,MAX(attempts) AS max FROM ape_login_rate_limits').first();
  assert.equal(rate.n,3);assert.equal(rate.max,1);
  assert.equal(await count(db),1,'compiled Pages handler failed to create a challenge after generic acceptance');
  if(mock)mock.assertNoPendingInterceptors();else{assert.equal(simulated,1);assert.equal(unexpected,0);}
 }finally{await mf.dispose();if(mock)await mock.close();}
 });
}
