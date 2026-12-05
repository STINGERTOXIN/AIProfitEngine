import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {prepareReplacement} from '../lib/replacement-invitation.mjs';
import {hashToken,activateInvitation} from '../lib/onboarding.mjs';

function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT,contact_email TEXT); INSERT INTO ape_businesses VALUES(18,'approved','test@example.invalid');");
 for(const f of ['phase8-onboarding-foundation.sql','phase8c-replacement-ledger.sql']) db.exec(readFileSync(new URL('../docs/'+f,import.meta.url),'utf8'));
 db.exec("CREATE TABLE ape_invitation_delivery_jobs(application_id INTEGER PRIMARY KEY,status TEXT,attempts INTEGER,last_error_code TEXT,lease_id TEXT,lease_until INTEGER); INSERT INTO ape_invitation_delivery_jobs VALUES(18,'sent',2,NULL,NULL,NULL); CREATE TABLE ape_invitation_retry_history(application_id INTEGER,attempts INTEGER,status TEXT); INSERT INTO ape_invitation_retry_history VALUES(18,1,'failed'); INSERT INTO ape_customer_accounts(application_id,email) VALUES(18,'test@example.invalid');");
 const adapter={prepare(sql){return {bind(...args){const run=()=>({meta:db.prepare(sql).run(...args)});return {run:async()=>run(),execute:run}}}},async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>s.execute());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
 const env={DB:adapter,REPLACEMENT_INVITATION_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'false',INVITATION_RECOVERY_ENABLED:'false',ONBOARDING_ENABLED:'true',ONBOARDING_ORIGIN:'https://aiprofitengine.ai',ONBOARDING_ALLOWED_APPLICATION_ID:'18',REPLACEMENT_RECIPIENT:'test@example.invalid',RESEND_API_KEY:'mock-only',RESEND_FROM_EMAIL:'welcome@aiprofitengine.ai'};
 return {db,env,adapter};
}
test('concurrent requests send once, preserve history, and allow single-use activation',async()=>{
 const {db,env,adapter}=fixture();try{
 let calls=0,token;const send=async(_env,data)=>{calls++;token=data.token;return {sent:true}};
 const results=await Promise.all([prepareReplacement(env,send),prepareReplacement(env,send)]);
 assert.deepEqual(results.map(x=>x.status).sort(),['blocked','provider_accepted']);
 assert.equal(calls,1);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,1);
 assert.equal(db.prepare('SELECT token_hash FROM ape_activation_tokens').get().token_hash,await hashToken(token));
 assert.deepEqual({...db.prepare('SELECT status,attempts FROM ape_invitation_delivery_jobs').get()},{status:'sent',attempts:2});
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_invitation_retry_history').get().n,1);
 assert.equal(await activateInvitation(adapter,token),true);
 assert.equal(await activateInvitation(adapter,token),false);
 }finally{db.close()}
});
test('ambiguous transport is terminal for automatic processing',async()=>{
 const {db,env}=fixture();try{let calls=0;const send=async()=>{calls++;throw Error('mock timeout')};
 assert.equal((await prepareReplacement(env,send)).status,'review_required');
 assert.equal((await prepareReplacement(env,send)).status,'blocked');
 assert.equal(calls,1);
 }finally{db.close()}
});
for(const [name,sql] of [['wrong recipient',"UPDATE ape_businesses SET contact_email='other@example.invalid'"],['missing failure archive','DELETE FROM ape_invitation_retry_history'],['wrong attempt count','UPDATE ape_invitation_delivery_jobs SET attempts=1'],['active account',"UPDATE ape_customer_accounts SET status='active'"],['unrevoked token',"INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) VALUES(printf('%064d',1),1,unixepoch()+3600)"],['consumed token',"INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at,consumed_at,revoked_at) VALUES(printf('%064d',1),1,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"]]){
 test(name+' blocks replacement',async()=>{const {db,env}=fixture();try{db.exec(sql);let calls=0;assert.equal((await prepareReplacement(env,async()=>{calls++;return {sent:true}})).status,'blocked');assert.equal(calls,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_replacement_invitation_ledger').get().n,0)}finally{db.close()}});
}
test('disabled or wrong scope cannot send',async()=>{const {db,env}=fixture();try{for(const changes of [{REPLACEMENT_INVITATION_ENABLED:'false'},{AUTO_INVITATIONS_ENABLED:'true'},{INVITATION_RECOVERY_ENABLED:'true'},{ONBOARDING_ALLOWED_APPLICATION_ID:'19'}]){assert.equal((await prepareReplacement({...env,...changes},async()=>{throw Error('unexpected send')})).status,'disabled')}}finally{db.close()}});

import dashboardWorker from '../workers/replacement-invitation-dashboard.mjs';

test('standalone scheduled Worker gates delivery and sends exactly once under concurrent invocation',async()=>{
 const {db,env}=fixture();
 const originalFetch=globalThis.fetch;
 let calls=0, token;
 const invoke=async(e)=>{const pending=[];await dashboardWorker.scheduled({},e,{waitUntil(p){pending.push(p)}});await Promise.all(pending)};
 try {
  globalThis.fetch=async(url,options)=>{
   calls++;
   assert.equal(url,'https://api.resend.com/emails');
   assert.equal(options.method,'POST');
   assert.equal(options.redirect,'manual');
   const body=JSON.parse(options.body);
   assert.deepEqual(body.to,['test@example.invalid']);
   assert.equal(body.from,'welcome@aiprofitengine.ai');
   token=body.text.match(/#token=([a-f0-9]{64})/)[1];
   return new Response('{}',{status:200});
  };
  const response=await dashboardWorker.fetch(new Request('https://example.invalid/',{method:'POST'}),env);
  assert.equal(response.status,404);
  await invoke({...env,REPLACEMENT_INVITATION_ENABLED:'false'});
  assert.equal(calls,0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_replacement_invitation_ledger').get().n,0);
  await Promise.all([invoke(env),invoke(env)]);
  assert.equal(calls,1);
  assert.equal(db.prepare('SELECT status FROM ape_replacement_invitation_ledger').get().status,'provider_accepted');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,1);
  assert.equal(db.prepare('SELECT token_hash FROM ape_activation_tokens').get().token_hash,await hashToken(token));
  assert.deepEqual({...db.prepare('SELECT status,attempts FROM ape_invitation_delivery_jobs').get()},{status:'sent',attempts:2});
  assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_invitation_retry_history').get().n,1);
  await invoke(env);
  assert.equal(calls,1);
 }finally{globalThis.fetch=originalFetch;db.close()}
});

test('standalone scheduled Worker never retries ambiguous transport',async()=>{
 const {db,env}=fixture();
 const originalFetch=globalThis.fetch;
 let calls=0;
 const invoke=async()=>{const pending=[];await dashboardWorker.scheduled({},env,{waitUntil(p){pending.push(p)}});await Promise.all(pending)};
 try{
  globalThis.fetch=async()=>{calls++;throw new TypeError('mock transport failure')};
  await invoke();await invoke();
  assert.equal(calls,1);
  assert.equal(db.prepare('SELECT status FROM ape_replacement_invitation_ledger').get().status,'review_required');
 }finally{globalThis.fetch=originalFetch;db.close()}
});
