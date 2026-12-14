import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname} from 'node:path';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Miniflare,createFetchMock} from 'miniflare';

const origin='https://aiprofitengine.ai';
const email='pilot@example.invalid';
const bundle=process.env.APE_PAGES_TEST_BUNDLE;
assert.ok(bundle,'Requires a local Wrangler Pages-generated bundle');
const count=async(db)=>(await db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').first()).n;

test('compiled Pages routing and background sign-in pipeline, disposable D1',{timeout:30000},async()=>{
 const mock=createFetchMock();
 mock.disableNetConnect();
 mock.get('https://api.resend.com').intercept({method:'POST',path:'/emails'}).reply(200,'{}');
 const mf=new Miniflare({
  modules:true,modulesRoot:dirname(bundle),scriptPath:bundle,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],
  compatibilityDate:'2026-01-01',d1Databases:['DB'],
  serviceBindings:{ASSETS:()=>new Response(null,{status:404})},
  bindings:{CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),
   RESEND_API_KEY:'synthetic-only-not-a-real-key',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'true'},
  fetchMock:mock
 });
 try{
  const db=await mf.getD1Database('DB');
  await db.prepare("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)").run();
  for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql']){
   const sql=readFileSync(new URL('../docs/'+name,import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
   for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO ape_businesses(id,status) VALUES(9001,'approved')").run();
  await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,?,'active')").bind(email).run();
  const url=origin+'/api/customer/login/request';
  // Local dispatch only. Check deployed route shape without sending an email.
  const get=await mf.dispatchFetch(url);
  assert.equal(get.status,405);
  assert.equal(await count(db),0);
  const post=await mf.dispatchFetch(url,{method:'POST',
   headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.42'},body:JSON.stringify({email})});
  assert.equal(post.status,202);
  assert.deepEqual(await post.json(),{ok:true});
  const until=Date.now()+10000;
  while(Date.now()<until){
   if(await count(db)===1&&mock.pendingInterceptors().length===0)break;
   await sleep(50);
  }
  const rate=await db.prepare('SELECT COUNT(*) AS n,MAX(attempts) AS max FROM ape_login_rate_limits').first();
  assert.equal(rate.n,3);assert.equal(rate.max,1);
  assert.equal(await count(db),1,'compiled Pages handler failed to create a challenge after generic acceptance');
  mock.assertNoPendingInterceptors();
 }finally{await mf.dispose();await mock.close();}
});
