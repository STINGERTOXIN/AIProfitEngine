import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {enqueueInvitation,processInvitationRecovery} from '../lib/invitation-recovery.mjs';
test('disabled worker does not access database',async()=>{
 assert.deepEqual(await processInvitationRecovery({}),{processed:0,disabled:true});
});
test('queue deduplicates, excludes pending applications, retries configuration failures and quarantines interrupted sends',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT,contact_email TEXT); INSERT INTO ape_businesses VALUES(1,'approved','a@example.invalid'),(2,'pending','b@example.invalid'),(3,'approved','c@example.invalid');");
 db.exec(readFileSync(new URL('../docs/phase8-invitation-recovery.sql',import.meta.url),'utf8'));
 const adapter={prepare(sql){const bind=(...args)=>({first:async()=>db.prepare(sql).get(...args),run:async()=>({meta:db.prepare(sql).run(...args)})});return {...bind(),bind};}};
 await enqueueInvitation(adapter,1);await enqueueInvitation(adapter,1);await enqueueInvitation(adapter,2);await enqueueInvitation(adapter,3);
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ape_invitation_delivery_jobs').get().n,2);
 db.exec("UPDATE ape_invitation_delivery_jobs SET status='processing',lease_id='interrupted',lease_until=0 WHERE application_id=3");
 const env={DB:adapter,INVITATION_RECOVERY_ENABLED:'true',ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',ONBOARDING_ALLOWED_APPLICATION_ID:'1',ONBOARDING_ORIGIN:'https://aiprofitengine.ai'};
 const job=id=>db.prepare('SELECT * FROM ape_invitation_delivery_jobs WHERE application_id=?').get(id);
 for(let i=1;i<=5;i++){
 assert.equal((await processInvitationRecovery(env)).processed,1);
 assert.equal(job(1).attempts,i);
 assert.equal(job(1).status,i===5?'failed':'pending');
 if(i<5){assert.ok(job(1).next_attempt_at>Math.floor(Date.now()/1000));db.exec('UPDATE ape_invitation_delivery_jobs SET next_attempt_at=0 WHERE application_id=1');}
 }
 assert.equal(job(3).status,'failed');
 assert.equal(job(3).last_error_code,'interrupted_delivery_review');
 assert.equal((await processInvitationRecovery(env)).processed,0);
 }finally{db.close();}
});

test('exact dashboard production Worker stays disabled, claims only allowlisted job, and sends once',async t=>{
 const {default:worker}=await import('../workers/invitation-recovery-dashboard.mjs');
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT,contact_email TEXT); INSERT INTO ape_businesses VALUES(17,'approved','other@example.invalid'),(18,'approved','controlled@example.invalid'),(19,'approved','interrupted@example.invalid');");
 for(const file of ['phase8-onboarding-foundation.sql','phase8-invitation-recovery.sql']) db.exec(readFileSync(new URL('../docs/'+file,import.meta.url),'utf8'));
 db.exec("INSERT INTO ape_customer_accounts(application_id,email) SELECT id,contact_email FROM ape_businesses; INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT lower(hex(randomblob(32))),id,unixepoch()-60 FROM ape_customer_accounts WHERE application_id=18; INSERT INTO ape_invitation_delivery_jobs(application_id) VALUES(17),(18),(19); UPDATE ape_invitation_delivery_jobs SET status='processing',lease_id='expired',lease_until=0 WHERE application_id=19;");
 const adapter={prepare(sql){const bind=(...args)=>({first:async()=>db.prepare(sql).get(...args),run:async()=>({meta:db.prepare(sql).run(...args)}),execute:()=>({meta:db.prepare(sql).run(...args)})});return {...bind(),bind};},async batch(stmts){db.exec('BEGIN');try{const result=stmts.map(s=>s.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 let sends=0;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  sends++;
  assert.equal(url,'https://api.resend.com/emails');
  const body=JSON.parse(options.body);
  assert.deepEqual(body.to,['controlled@example.invalid']);
  assert.match(body.text,/https:\/\/aiprofitengine\.ai\/activate#token=[a-f0-9]{64}/);
  return Response.json({id:'mock-only'});
 });
 const env={DB:adapter,INVITATION_RECOVERY_ENABLED:'true',ONBOARDING_ENABLED:'false',AUTO_INVITATIONS_ENABLED:'false',ONBOARDING_ALLOWED_APPLICATION_ID:'18',ONBOARDING_ORIGIN:'https://aiprofitengine.ai',RESEND_API_KEY:'mock-key',RESEND_FROM_EMAIL:'welcome@example.invalid',INVITATION_MAX_ATTEMPTS:'2'};
 async function run(overrides={}){let task;await worker.scheduled({}, {...env,...overrides},{waitUntil(p){task=p;}});await task;}
 const job=id=>db.prepare('SELECT * FROM ape_invitation_delivery_jobs WHERE application_id=?').get(id);
 const tokens=()=>db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n;
 await run();
 assert.equal(sends,0);assert.equal(tokens(),1);assert.equal(job(18).attempts,0);assert.equal(job(19).status,'failed');
 const enabled={ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true'};
 await run({...enabled,ONBOARDING_ALLOWED_APPLICATION_ID:'invalid'});
 await run({...enabled,RESEND_API_KEY:''});
 await run({...enabled,INVITATION_MAX_ATTEMPTS:undefined});
 await run({...enabled,INVITATION_MAX_ATTEMPTS:'6'});
 assert.equal(sends,0);assert.equal(job(18).attempts,0);
 assert.equal((await worker.fetch()).status,404);
 await Promise.all([run(enabled),run(enabled)]);
 await run(enabled);
 assert.equal(sends,1);assert.equal(job(18).status,'sent');assert.equal(job(18).attempts,1);
 assert.equal(job(17).status,'pending');assert.equal(job(17).attempts,0);
 assert.equal(tokens(),2);
 // Simulate an operator-authorized retry retaining the first attempt.
 db.exec("UPDATE ape_invitation_delivery_jobs SET status='pending',next_attempt_at=0 WHERE application_id=18");
 t.mock.method(globalThis,'fetch',async()=>{sends++;return new Response(null,{status:503});});
 await Promise.all([run(enabled),run(enabled)]);
 assert.equal(sends,2);assert.equal(job(18).attempts,2);assert.equal(job(18).status,'failed');
 // Even an accidental requeue cannot exceed the configured budget.
 db.exec("UPDATE ape_invitation_delivery_jobs SET status='pending',next_attempt_at=0 WHERE application_id=18");
 await run(enabled);assert.equal(sends,2);assert.equal(job(18).attempts,2);
 assert.equal(job(17).attempts,0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens WHERE revoked_at IS NULL AND consumed_at IS NULL AND expires_at>unixepoch()').get().n,1);
});
