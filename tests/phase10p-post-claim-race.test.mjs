import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
test('characterization: legacy evidence arriving after recovery claim bypasses guard',async t=>{
 const {default:worker}=await import('../workers/invitation-recovery-dashboard.mjs');
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec("CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT,contact_email TEXT); INSERT INTO ape_businesses VALUES(17,'approved','other@example.invalid'),(18,'approved','controlled@example.invalid'),(19,'approved','interrupted@example.invalid');");
 for(const file of ['phase8-onboarding-foundation.sql','phase8-invitation-recovery.sql']) db.exec(readFileSync(new URL('../docs/'+file,import.meta.url),'utf8'));
 db.exec("INSERT INTO ape_customer_accounts(application_id,email) SELECT id,contact_email FROM ape_businesses; INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT lower(hex(randomblob(32))),id,unixepoch()-60 FROM ape_customer_accounts WHERE application_id=18; INSERT INTO ape_invitation_delivery_jobs(application_id) VALUES(17),(18),(19); UPDATE ape_invitation_delivery_jobs SET status='processing',lease_id='expired',lease_until=0 WHERE application_id=19;");
 const adapter={prepare(sql){const bind=(...args)=>({first:async()=>db.prepare(sql).get(...args),run:async()=>({meta:db.prepare(sql).run(...args)}),execute:()=>({meta:db.prepare(sql).run(...args)})});return {...bind(),bind};},async batch(stmts){db.exec('BEGIN');try{const result=stmts.map(s=>s.execute());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 db.exec("CREATE TABLE ape_replacement_invitation_ledger(application_id INTEGER PRIMARY KEY REFERENCES ape_businesses(id),claim_id TEXT NOT NULL UNIQUE,status TEXT NOT NULL CHECK(status IN ('claimed','provider_accepted','review_required')),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,finished_at TEXT); CREATE TABLE ape_replacement_invitation_retry_ledger(application_id INTEGER PRIMARY KEY REFERENCES ape_replacement_invitation_ledger(application_id),claim_id TEXT NOT NULL UNIQUE,status TEXT NOT NULL CHECK(status IN ('claimed','provider_accepted','review_required')),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,finished_at TEXT); UPDATE ape_invitation_delivery_jobs SET status='pending',attempts=2 WHERE application_id=18;");
 // Simulate a separate writer immediately after the atomic recovery claim.
 const prepare=adapter.prepare.bind(adapter);
 let injected=false;
 adapter.prepare=function(sql){
  const statement=prepare(sql);
  if(!sql.includes('RETURNING application_id,attempts')) return statement;
  return {...statement,bind(...args){
   const bound=statement.bind(...args);
   return {...bound,async first(){
    const job=await bound.first();
    if(job&&!injected){
     injected=true;
     db.exec("INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status) VALUES(18,'synthetic-race','provider_accepted')");
    }
    return job;
   }};
  }};
 };
 let sends=0;
 t.mock.method(globalThis,'fetch',async()=>{sends++;throw Error('unexpected transport');});
 const env={DB:adapter,INVITATION_LEGACY_GUARD_ENABLED:'true',INVITATION_RECOVERY_ENABLED:'true',INVITATION_MAX_ATTEMPTS:'5',ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',ONBOARDING_ALLOWED_APPLICATION_ID:'18',ONBOARDING_ORIGIN:'https://aiprofitengine.ai',RESEND_API_KEY:'mock-key',RESEND_FROM_EMAIL:'welcome@example.invalid'};
 const snapshot=()=>['ape_activation_tokens','ape_replacement_invitation_ledger','ape_replacement_invitation_retry_ledger','ape_customer_accounts'].map(table=>db.prepare('SELECT * FROM '+table+' ORDER BY 1').all()).concat([db.prepare('SELECT * FROM ape_invitation_delivery_jobs WHERE application_id=17 ORDER BY application_id').all()]);
 const before=snapshot();
 async function run(){let task;await worker.scheduled({},env,{waitUntil(p){task=p;}});await task;}
 await run();
 await run();
 // Known gap, not desired behavior: the guard only checks before claim.
 assert.equal(injected,true);
 assert.equal(sends,1);
 assert.equal(db.prepare('SELECT status FROM ape_replacement_invitation_ledger WHERE application_id=18').get().status,'provider_accepted');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,2);
 assert.equal(db.prepare('SELECT status FROM ape_invitation_delivery_jobs WHERE application_id=18').get().status,'failed');
 assert.notDeepEqual(snapshot(),before);
 assert.equal(db.prepare('SELECT status FROM ape_invitation_delivery_jobs WHERE application_id=17').get().status,'pending');
});
