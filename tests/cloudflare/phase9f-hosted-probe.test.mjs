import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Guard unit tests use a stub for the upstream handler; they do not claim to
// exercise hosted Pages lifecycle, D1 semantics or real delivery.
const source=await readFile(new URL('./phase9f-hosted-probe.mjs',import.meta.url),'utf8');
const module=await import('data:text/javascript;base64,'+Buffer.from(source.replace(
  "import {onRequestPost as requestLogin} from '../../functions/api/customer/login/request.js';",
  "const requestLogin=async args=>{globalThis.__phase9fCaptured=args;return Response.json({ok:true},{status:202});};"
)).toString('base64'));
const secret='a'.repeat(64);
function fixture({state='armed',accounts=1,changes=1}={}){
  const calls=[];
  const db={prepare(sql){calls.push(sql);return {
    bind(){return this;},
    async first(){return sql.includes('SELECT state')?{state}:{accounts,businesses:1,challenges:0,buckets:0,eligible:1};},
    async run(){return {meta:{changes}};}
  };}};
  return {calls,db,env:{PHASE9F_PROBE_ENABLED:'true',PHASE9F_PROBE_SECRET:secret,PHASE9F_PROBE_DB:db}};
}
function req(host='ape-phase9f-hosted-probe.pages.dev',auth=secret){
  return new Request('https://'+host+'/probe',{method:'POST',headers:{Authorization:'Bearer '+auth}});
}
const w=()=>{};
test('wrong host, disabled, missing secret, production DB, and Resend credentials fail before D1',async()=>{
  for(const [host,patch] of [['aiprofitengine.ai',{}],['ape-phase9f-hosted-probe.pages.dev',{PHASE9F_PROBE_ENABLED:'false'}],['ape-phase9f-hosted-probe.pages.dev',{PHASE9F_PROBE_SECRET:undefined}],['ape-phase9f-hosted-probe.pages.dev',{DB:{}}],['ape-phase9f-hosted-probe.pages.dev',{RESEND_API_KEY:'dummy'}],['ape-phase9f-hosted-probe.pages.dev',{RESEND_FROM_EMAIL:'dummy'}]]){
    const {env,calls}=fixture();
    assert.equal((await module.onRequestPost({request:req(host),env:{...env,...patch},waitUntil:w})).status,404);
    assert.equal(calls.length,0);
  }
});
test('wrong secret rejects before D1',async()=>{
  const {env,calls}=fixture();
  assert.equal((await module.onRequestPost({request:req(undefined,'b'.repeat(64)),env,waitUntil:w})).status,404);
  assert.equal(calls.length,0);
});
test('missing or consumed sentinel and unsafe fixture reject',async()=>{
  for(const f of [fixture({state:null}),fixture({state:'claimed'}),fixture({accounts:2}),fixture({changes:0})]){
    assert.equal((await module.onRequestPost({request:req(),env:f.env,waitUntil:w})).status,409);
  }
});
test('valid one-shot claim supplies only synthetic request and allowlisted env',async()=>{
  const {env,db}=fixture();
  assert.equal((await module.onRequestPost({request:req(),env,waitUntil:w})).status,202);
  const args=globalThis.__phase9fCaptured;
  assert.deepEqual(await args.request.json(),{email:'phase9f-probe@example.invalid'});
  assert.equal(args.request.url,'https://aiprofitengine.ai/api/customer/login/request');
  assert.equal(args.waitUntil,w);
  assert.equal(args.env.DB,db);
  assert.deepEqual(Object.keys(args.env).sort(),['CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED','CUSTOMER_LOGIN_ENABLED','DB','LOGIN_RATE_LIMIT_SECRET','ONBOARDING_ORIGIN'].sort());
  delete globalThis.__phase9fCaptured;
});
