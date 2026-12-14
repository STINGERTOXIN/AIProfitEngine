import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {Miniflare,createFetchMock} from 'miniflare';

const origin='https://aiprofitengine.ai';
const email='pilot@example.invalid';
const root=fileURLToPath(new URL('../',import.meta.url));
const scripts=['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql'];
async function count(db,table){
 return (await db.prepare('SELECT COUNT(*) AS n FROM '+table).first()).n;
}
for(const [name,recipient,eligible] of [['eligible',email,true],['unknown','unknown@example.invalid',false]]){
 test('workerd with isolated D1: '+name,{timeout:30000},async()=>{
  const mock=createFetchMock();
  mock.disableNetConnect();
  // Only a fake provider response is allowed; no real credentials or network.
  if(eligible)mock.get('https://api.resend.com').intercept({method:'POST',path:'/emails'}).reply(200,'{}');
  const mf=new Miniflare({
   modules:true,
   modulesRoot:root,
   scriptPath:fileURLToPath(new URL('./cloudflare/phase9f-login-runtime-worker.mjs',import.meta.url)),
   modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],
   compatibilityDate:'2026-01-01',
   d1Databases:['DB'],
   bindings:{CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),RESEND_API_KEY:'synthetic-only-not-a-real-key',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'true'},
   fetchMock:mock,
  });
  try{
   const db=await mf.getD1Database('DB');
   await db.prepare("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)").run();
   await db.prepare("CREATE TABLE isolated_completion_marker(done INTEGER NOT NULL)").run();
   for(const name of scripts){
    const sql=readFileSync(new URL('../docs/'+name,import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
    for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean)) await db.prepare(statement).run();
   }
   await db.prepare("INSERT INTO ape_businesses(id,status) VALUES(9001,'approved')").run();
   await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,?,'active')").bind(email).run();
   // dispatchFetch invokes the local workerd instance, not the hosted domain.
   const response=await mf.dispatchFetch(origin+'/api/customer/login/request',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.42'},body:JSON.stringify({email:recipient})
   });
   assert.equal(response.status,202);
   assert.deepEqual(await response.json(),{ok:true});
   const until=Date.now()+10000;
   while(Date.now()<until&&await count(db,'isolated_completion_marker')===0)await sleep(50);
   assert.equal(await count(db,'isolated_completion_marker'),1,'background task did not complete after the response');
   const rates=await db.prepare('SELECT COUNT(*) AS n,MAX(attempts) AS max FROM ape_login_rate_limits').first();
   assert.equal(rates.n,3);assert.equal(rates.max,1);
   assert.equal(await count(db,'ape_customer_login_challenges'),eligible?1:0);
   mock.assertNoPendingInterceptors();
  }finally{await mf.dispose();await mock.close();}
 });
}
