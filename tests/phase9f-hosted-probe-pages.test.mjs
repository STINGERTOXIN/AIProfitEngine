import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname} from 'node:path';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Miniflare,createFetchMock} from 'miniflare';
const bundle=process.env.APE_HOSTED_PROBE_TEST_BUNDLE;
assert.ok(bundle);
const secret='a'.repeat(64);
test('compiled independent Pages probe: authorization, one claim, actual challenge, no network',{timeout:30000},async()=>{
 const mock=createFetchMock();mock.disableNetConnect();
 const mf=new Miniflare({modules:true,modulesRoot:dirname(bundle),scriptPath:bundle,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-01-01',
 d1Databases:['PHASE9F_PROBE_DB'],serviceBindings:{ASSETS:()=>new Response(null,{status:404})},bindings:{PHASE9F_PROBE_ENABLED:'true',PHASE9F_PROBE_SECRET:secret},fetchMock:mock});
 try{
 const db=await mf.getD1Database('PHASE9F_PROBE_DB');
 await db.prepare("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)").run();
 for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql']){
  const sql=readFileSync(new URL('../docs/'+name,import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
  for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
 }
 await db.prepare("INSERT INTO ape_businesses(id,status) VALUES(9001,'approved')").run();
 await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,'phase9f-probe@example.invalid','active')").run();
 await db.prepare("CREATE TABLE ape_phase9f_probe_guard(id INTEGER PRIMARY KEY,purpose TEXT,state TEXT,claimed_at TEXT)").run();
 await db.prepare("INSERT INTO ape_phase9f_probe_guard(id,purpose,state) VALUES(1,'isolated-phase9f-no-mail','armed')").run();
 const url='https://ape-phase9f-hosted-probe.pages.dev/probe';
 const post=(target,key)=>mf.dispatchFetch(target,{method:'POST',headers:{Authorization:'Bearer '+key}});
 const marker=()=>db.prepare('SELECT state FROM ape_phase9f_probe_guard WHERE id=1').first();
 const count=async()=>(await db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').first()).n;
 assert.equal((await post('https://aiprofitengine.ai/probe',secret)).status,404);
 assert.equal((await post(url,'b'.repeat(64))).status,404);
 assert.equal((await marker()).state,'armed');assert.equal(await count(),0);
 const response=await post(url,secret);
 assert.equal(response.status,202);assert.deepEqual(await response.json(),{ok:true});
 const until=Date.now()+10000;while(Date.now()<until&&await count()!==1)await sleep(50);
 assert.equal(await count(),1);assert.equal((await marker()).state,'claimed');
 const rate=await db.prepare('SELECT COUNT(*) AS n,MAX(attempts) AS max FROM ape_login_rate_limits').first();
 assert.equal(rate.n,3);assert.equal(rate.max,1);
 assert.equal((await post(url,secret)).status,409);assert.equal(await count(),1);
 mock.assertNoPendingInterceptors();
 }finally{await mf.dispose();await mock.close();}
});
