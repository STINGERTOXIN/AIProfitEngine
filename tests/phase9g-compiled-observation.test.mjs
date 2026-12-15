import test from 'node:test';
import assert from 'node:assert/strict';
import {dirname} from 'node:path';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Miniflare,createFetchMock} from 'miniflare';
const bundle=process.env.APE_PHASE9G_BUNDLE;
assert.ok(bundle);
test('compiled local Pages: atomic claim, real crypto and D1 stages, no network',{timeout:35000},async()=>{
 const mock=createFetchMock();mock.disableNetConnect();
 const mf=new Miniflare({modules:true,modulesRoot:dirname(bundle),scriptPath:bundle,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-01-01',d1Databases:['PHASE9G_DB'],serviceBindings:{ASSETS:()=>new Response(null,{status:404})},bindings:{PHASE9G_LOCAL_ONLY:'true'},fetchMock:mock});
 try{
 const db=await mf.getD1Database('PHASE9G_DB');
 await db.prepare("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)").run();
 for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql']){
  const sql=readFileSync(new URL('../docs/'+name,import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
  for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
 }
 await db.prepare("INSERT INTO ape_businesses VALUES(9001,'approved')").run();
 await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,'phase9g@example.invalid','active')").run();
 await db.prepare("CREATE TABLE phase9g_test_guard(id INTEGER PRIMARY KEY,purpose TEXT,state TEXT,starts_at INTEGER,expires_at INTEGER,trace_id TEXT,stages TEXT)").run();
 const now=Date.now();
 await db.prepare("INSERT INTO phase9g_test_guard VALUES(1,'synthetic-local-only','armed',?,?,NULL,NULL)").bind(now-2000,now-1000).run();
 const post=(url='https://phase9g.invalid/probe')=>mf.dispatchFetch(url,{method:'POST'});
 const guard=()=>db.prepare('SELECT * FROM phase9g_test_guard WHERE id=1').first();
 assert.equal((await post('https://aiprofitengine.ai/probe')).status,404);
 assert.equal((await post()).status,409);
 assert.equal((await guard()).state,'armed');
 await db.prepare('UPDATE phase9g_test_guard SET starts_at=?,expires_at=? WHERE id=1').bind(now-1000,now+60000).run();
 const responses=await Promise.all([post(),post()]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[202,409]);
 assert.deepEqual(await responses.find(r=>r.status===202).json(),{ok:true});
 let row;const until=Date.now()+10000;
 while(Date.now()<until){row=await guard();if(row.stages)break;await sleep(50);}
 assert.equal(row.state,'claimed');
 assert.match(row.trace_id,/^[a-f0-9-]{36}$/);
 assert.deepEqual(JSON.parse(row.stages),['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started','insert_one','challenge_ready','provider_started','provider_finished']);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').first()).n,1);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ape_login_rate_limits').first()).n,3);
 assert.equal((await post()).status,409);
 mock.assertNoPendingInterceptors();
 }finally{await mf.dispose();await mock.close();}
});

for(const failInsert of [false,true]){
test('compiled Pages separate durable stage storage: '+(failInsert?'injected insert failure':'success'),{timeout:35000},async()=>{
 const mock=createFetchMock();mock.disableNetConnect();
 const secret='b'.repeat(64);
 const mf=new Miniflare({modules:true,modulesRoot:dirname(bundle),scriptPath:bundle,modulesRules:[{type:'ESModule',include:['**/*.js'],fallthrough:true}],compatibilityDate:'2026-01-01',d1Databases:['PHASE9G_DB','PHASE9G_STORE'],serviceBindings:{ASSETS:()=>new Response(null,{status:404})},bindings:{PHASE9G_LOCAL_ONLY:'true',PHASE9G_TEST_SECRET:secret},fetchMock:mock});
 try{
 const db=await mf.getD1Database('PHASE9G_DB'),store=await mf.getD1Database('PHASE9G_STORE');
 await db.prepare("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL)").run();
 for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql']){
  const sql=readFileSync(new URL('../docs/'+name,import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
  for(const statement of sql.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
 }
 await db.prepare("INSERT INTO ape_businesses VALUES(9001,'approved')").run();
 await db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,'phase9g@example.invalid','active')").run();
 if(failInsert)await db.prepare("CREATE TRIGGER block_synthetic_insert BEFORE INSERT ON ape_customer_login_challenges BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run();
 const schema=readFileSync(new URL('./fixtures/phase9g-trace-store.sql',import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
 for(const statement of schema.split(';').map(s=>s.trim()).filter(Boolean))await store.prepare(statement).run();
 const now=Date.now();
 await store.prepare("INSERT INTO ape_stage_trace_gate VALUES(1,'ape-stage-only-v1','armed',?,?,NULL)").bind(now-1000,now+60000).run();
 const post=key=>mf.dispatchFetch('https://phase9g.invalid/store-probe',{method:'POST',headers:{'X-APE-Stage-Probe':key}});
 assert.equal((await post('c'.repeat(64))).status,409);
 assert.equal((await store.prepare('SELECT state FROM ape_stage_trace_gate').first()).state,'armed');
 const responses=await Promise.all([post(secret),post(secret)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[202,409]);
 assert.deepEqual(await responses.find(r=>r.status===202).json(),{ok:true});
 const expected=['lookup_started','lookup_one','token_started','token_ready','hash_started','hash_ready','insert_started',...(failInsert?['failed_at_insert_started']:['insert_one','challenge_ready','provider_started','provider_finished'])];
 let rows=[];const until=Date.now()+10000;
 while(Date.now()<until){rows=(await store.prepare('SELECT * FROM ape_stage_trace_events ORDER BY seq').all()).results;if(rows.length===expected.length)break;await sleep(50);}
 assert.deepEqual(rows.map(r=>r.stage),expected);
 assert.ok(!JSON.stringify(rows).includes('synthetic failure'));assert.ok(!JSON.stringify(rows).includes(secret));
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').first()).n,failInsert?0:1);
 assert.equal((await post(secret)).status,409);
 mock.assertNoPendingInterceptors();
 }finally{await mf.dispose();await mock.close();}
});
}
