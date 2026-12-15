import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {claimStageObserver} from '../lib/customer-stage-observer.mjs';
const key='a'.repeat(64),other='b'.repeat(64);
const request=(value=key)=>new Request('https://aiprofitengine.ai/api/customer/login/request',{headers:{'X-APE-Stage-Probe':value}});
function fixture(t,{expires=2000,starts=1000}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(readFileSync(new URL('./fixtures/phase9g-trace-store.sql',import.meta.url),'utf8'));
 db.prepare("INSERT INTO ape_stage_trace_gate VALUES(1,'ape-stage-only-v1','armed',?,?,NULL)").run(starts,expires);
 let queries=0,fail=false,time=1500;const pending=[],outcomes=[];
 const adapter={prepare(sql){queries++;const stmt=db.prepare(sql);return{bind(...args){return {first:async()=>stmt.get(...args),run:async()=>{if(fail)throw Error('private');return stmt.run(...args)}}}}}};
 const env={DB:{},CUSTOMER_STAGE_TRACE_DB:adapter,CUSTOMER_STAGE_TRACE_ENABLED:'true',CUSTOMER_STAGE_TRACE_SECRET:key};
 const claim=(patch={},req=request())=>claimStageObserver({request:req,env:{...env,...patch},waitUntil:p=>pending.push(p),now:()=>time,onOutcome:label=>outcomes.push(label)});
 return {db,adapter,claim,outcomes,queries:()=>queries,fail:()=>{fail=true},time:n=>{time=n},drain:()=>Promise.all(pending)};
}
test('disabled, missing secret, wrong secret, same binding: no DB read',async t=>{
 const f=fixture(t);
 for(const patch of [{CUSTOMER_STAGE_TRACE_ENABLED:'false'},{CUSTOMER_STAGE_TRACE_SECRET:undefined},{CUSTOMER_STAGE_TRACE_DB:undefined},{DB:f.adapter}])assert.equal(await f.claim(patch),null);
 assert.equal(await f.claim({},request(other)),null);
 assert.equal(f.queries(),0);
 assert.deepEqual(f.outcomes,['configured_secret_invalid','binding_unavailable','binding_unavailable','secret_mismatch']);
});
test('atomic one claim, bounded stage-only writes including errors',async t=>{
 const f=fixture(t);const results=await Promise.all([f.claim(),f.claim()]);assert.equal(results.filter(Boolean).length,1);assert.deepEqual(f.outcomes.sort(),['claimed','gate_not_claimed']);
 const trace=results.find(Boolean);
 trace('lookup_started');trace('failed_at_lookup_started');
 for(const bad of [null,'pilot@example.invalid',key,'failed_at_private'])trace(bad);
 for(let i=0;i<30;i++)trace('hash_ready');
 await f.drain();
 const rows=f.db.prepare('SELECT * FROM ape_stage_trace_events ORDER BY seq').all();
 assert.equal(rows.length,24);assert.equal(rows[0].stage,'lookup_started');assert.equal(rows[1].stage,'failed_at_lookup_started');
 for(const [index,row] of rows.entries()){assert.equal(row.seq,index+1);assert.equal(row.trace_id,rows[0].trace_id);}
 const output=JSON.stringify(rows);for(const data of [key,'pilot@example.invalid','private'])assert.ok(!output.includes(data));
});
test('time window expires and cannot be reclaimed',async t=>{
 const f=fixture(t);const trace=await f.claim();trace('lookup_started');await f.drain();
 f.time(2000);trace('lookup_one');await f.drain();assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM ape_stage_trace_events').get().n,1);assert.equal(await f.claim(),null);
});
test('expired before claim does not consume gate',async t=>{
 const f=fixture(t);f.time(2000);assert.equal(await f.claim(),null);
 assert.equal(f.db.prepare('SELECT state FROM ape_stage_trace_gate').get().state,'armed');
});
test('trace storage failure does not throw or expose exception',async t=>{
 const f=fixture(t);const trace=await f.claim();f.fail();assert.doesNotThrow(()=>trace('token_started'));await f.drain();
 assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM ape_stage_trace_events').get().n,0);
});

test('invalid header, expired gate and storage failure report only fixed outcomes',async t=>{
 const f=fixture(t);
 assert.equal(await f.claim({},request('private-invalid-header')),null);
 assert.equal(f.queries(),0);
 f.time(2000);assert.equal(await f.claim(),null);
 f.time(1500);
 assert.equal(await f.claim({CUSTOMER_STAGE_TRACE_DB:{prepare(){throw Error('private storage details')}}}),null);
 assert.deepEqual(f.outcomes,['probe_header_invalid','gate_not_claimed','gate_store_error']);
 assert.equal(f.db.prepare('SELECT state FROM ape_stage_trace_gate').get().state,'armed');
});
test('outcome logger failure cannot alter the claim',async t=>{
 const f=fixture(t);
 const trace=await claimStageObserver({request:request(),env:{DB:{},CUSTOMER_STAGE_TRACE_DB:f.adapter,CUSTOMER_STAGE_TRACE_ENABLED:'true',CUSTOMER_STAGE_TRACE_SECRET:key},waitUntil:()=>{},now:()=>1500,onOutcome(){throw Error('private')}});
 assert.equal(typeof trace,'function');
 assert.equal(f.db.prepare('SELECT state FROM ape_stage_trace_gate').get().state,'claimed');
});
