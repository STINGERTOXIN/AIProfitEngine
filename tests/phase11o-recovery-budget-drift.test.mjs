import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../workers/invitation-recovery-dashboard.mjs';

function fixture(t, attemptLimit, extraEnv = {}, {removeTransportAfterClaim=false} = {}) {
 const db = new DatabaseSync(':memory:');
 t.after(() => db.close());
 db.exec("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT,contact_email TEXT); INSERT INTO ape_businesses VALUES (9001,'approved','synthetic@example.invalid'),(9002,'approved','expired@example.invalid');");
 for (const file of ['phase8-onboarding-foundation.sql','phase8-invitation-recovery.sql'])
  db.exec(readFileSync(new URL('../docs/'+file,import.meta.url),'utf8'));
 db.exec("INSERT INTO ape_invitation_delivery_jobs(application_id,attempts) VALUES (9001,1),(9002,1); UPDATE ape_invitation_delivery_jobs SET status='processing',lease_id='expired-test',lease_until=0 WHERE application_id=9002;");
 const adapter = {
  prepare(sql) {
   const bind=(...args)=>({
    first:async()=>{
     const result=db.prepare(sql).get(...args);
     if(result&&removeTransportAfterClaim&&sql.includes('RETURNING application_id,attempts')) delete env.RESEND_API_KEY;
     return result;
    },
    run:async()=>({meta:db.prepare(sql).run(...args)}),
    execute:()=>({meta:db.prepare(sql).run(...args)})
   });
   return {...bind(),bind};
  },
  async batch(stmts) {
   db.exec('BEGIN');
   try { const result=stmts.map(s=>s.execute()); db.exec('COMMIT'); return result; }
   catch(e) { db.exec('ROLLBACK'); throw e; }
  }
 };
 let mockCalls=0;
 // Intercept all fetches. No real transport, credential or recipient is used.
 t.mock.method(globalThis,'fetch',async()=>{
  mockCalls++;
  throw new Error('synthetic ambiguous transport outcome');
 });
 const env={
  DB:adapter,
  INVITATION_RECOVERY_ENABLED:'true',
  INVITATION_LEGACY_GUARD_ENABLED:'false',
  ONBOARDING_ENABLED:'true',
  AUTO_INVITATIONS_ENABLED:'true',
  ONBOARDING_ALLOWED_APPLICATION_ID:'9001',
  ONBOARDING_ORIGIN:'https://aiprofitengine.ai',
  RESEND_API_KEY:'synthetic-not-a-key',
  RESEND_FROM_EMAIL:'mock@example.invalid',
  ...extraEnv
 };
 if(attemptLimit!==undefined) env.INVITATION_MAX_ATTEMPTS=attemptLimit;
 return {
  db, mockCalls:()=>mockCalls,
  job:id=>db.prepare('SELECT status,attempts,last_error_code FROM ape_invitation_delivery_jobs WHERE application_id=?').get(id),
  async run() {
   let task;
   await worker.scheduled({},env,{waitUntil(p){task=p;}});
   assert.ok(task);
   await task;
  }
 };
}

for(const [label,limit] of [['missing',undefined],['malformed','not-a-limit'],['numeric',2],['zero','0'],['too high','6'],['noncanonical','02'],['whitespace','2 '],['already exhausted','1']]) {
 test('explicit budget fails closed: '+label,async t=>{
  const f=fixture(t,limit);
  await f.run();
  assert.equal(f.mockCalls(),0);
  assert.deepEqual({...f.job(9001)},{status:'pending',attempts:1,last_error_code:null});
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,0);
  assert.equal(f.job(9002).last_error_code,'interrupted_delivery_review');
  await f.run();
  assert.equal(f.mockCalls(),0);
 });
}
test('delivery-disabled path preserves pending job and quarantines expired job',async t=>{
 const f=fixture(t,undefined,{AUTO_INVITATIONS_ENABLED:'false'});
 await f.run();
 assert.equal(f.mockCalls(),0);
 assert.deepEqual({...f.job(9001)},{status:'pending',attempts:1,last_error_code:null});
 assert.deepEqual({...f.job(9002)},{status:'failed',attempts:1,last_error_code:'interrupted_delivery_review'});
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,0);
});
test('recovery-disabled path changes neither job',async t=>{
 const f=fixture(t,undefined,{INVITATION_RECOVERY_ENABLED:'false'});
 await f.run();
 assert.equal(f.mockCalls(),0);
 assert.equal(f.job(9001).status,'pending');
 assert.equal(f.job(9002).status,'processing');
});

test('valid explicit limit permits one synthetic attempt with ambiguity quarantine',async t=>{
 const f=fixture(t,'2');
 await f.run();
 assert.equal(f.mockCalls(),1);
 assert.deepEqual({...f.job(9001)},{status:'failed',attempts:2,last_error_code:'delivery_review_required'});
 assert.equal(f.job(9002).last_error_code,'interrupted_delivery_review');
 await f.run();
 assert.equal(f.mockCalls(),1,'ambiguous job must not be sent again');
});
test('valid maximum does not override disabled delivery',async t=>{
 const f=fixture(t,'5',{AUTO_INVITATIONS_ENABLED:'false'});
 await f.run();
 assert.equal(f.mockCalls(),0);
 assert.equal(f.job(9001).status,'pending');
 assert.equal(f.job(9002).status,'failed');
});

for(const [limit,status] of [['2','failed'],['3','pending']]){
 test('pre-send configuration failure honors explicit retry budget '+limit,async t=>{
  const f=fixture(t,limit,{}, {removeTransportAfterClaim:true});
  await f.run();
  assert.equal(f.mockCalls(),0);
  assert.deepEqual({...f.job(9001)},{status,attempts:2,last_error_code:'not_configured'});
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,0);
  if(status==='pending'){
   assert.equal(f.db.prepare('SELECT next_attempt_at>unixepoch() delayed FROM ape_invitation_delivery_jobs WHERE application_id=9001').get().delayed,1);
  }
 });
}
