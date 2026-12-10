import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {prepareReplacement} from '../workers/replacement-invitation-retry-draft.mjs';
function setup(){
 const d=new DatabaseSync(':memory:');
 d.exec(`CREATE TABLE ape_customer_accounts(id INTEGER,application_id INTEGER,status TEXT,email TEXT);
 CREATE TABLE ape_businesses(id INTEGER,status TEXT,contact_email TEXT);
 CREATE TABLE ape_invitation_delivery_jobs(application_id INTEGER,status TEXT,attempts INTEGER,last_error_code TEXT,lease_id TEXT,lease_until INTEGER);
 CREATE TABLE ape_invitation_retry_history(application_id INTEGER,attempts INTEGER,status TEXT);
 CREATE TABLE ape_activation_tokens(token_hash TEXT PRIMARY KEY,account_id INTEGER,expires_at INTEGER,revoked_at INTEGER,consumed_at INTEGER);
 CREATE TABLE ape_replacement_invitation_ledger(application_id INTEGER PRIMARY KEY,claim_id TEXT,status TEXT);
 CREATE TABLE ape_replacement_invitation_retry_ledger(application_id INTEGER PRIMARY KEY REFERENCES ape_replacement_invitation_ledger(application_id),claim_id TEXT UNIQUE NOT NULL,status TEXT CHECK(status IN ('claimed','provider_accepted','review_required')) NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,finished_at TEXT);
 INSERT INTO ape_customer_accounts VALUES(1,18,'invited','test@example.com');
 INSERT INTO ape_businesses VALUES(18,'approved','test@example.com');
 INSERT INTO ape_invitation_delivery_jobs VALUES(18,'sent',2,NULL,NULL,NULL);
 INSERT INTO ape_invitation_retry_history VALUES(18,1,'failed');
 INSERT INTO ape_replacement_invitation_ledger VALUES(18,'old','review_required');
 INSERT INTO ape_activation_tokens VALUES('old',1,0,1,NULL);`);
 const DB={prepare(s){return {bind(...a){return {async run(){return {meta:{changes:Number(d.prepare(s).run(...a).changes)}}}}}}},async batch(stmts){d.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());d.exec('COMMIT');return r}catch(e){d.exec('ROLLBACK');throw e}}};
 const env={DB,REPLACEMENT_RECIPIENT:'test@example.com',REPLACEMENT_RETRY_ENABLED:'true',REPLACEMENT_INVITATION_ENABLED:'false',AUTO_INVITATIONS_ENABLED:'false',INVITATION_RECOVERY_ENABLED:'false',ONBOARDING_ENABLED:'true',ONBOARDING_ORIGIN:'https://aiprofitengine.ai',ONBOARDING_ALLOWED_APPLICATION_ID:'18',RESEND_API_KEY:'fake',RESEND_FROM_EMAIL:'welcome@aiprofitengine.ai'};
 return {d,env};
}
for(const scenario of ['success','failure','disabled','wrong-recipient','wrong-original','active-token']){
 const {d,env}=setup();let sends=0;
 if(scenario==='disabled')env.REPLACEMENT_RETRY_ENABLED='false';
 if(scenario==='wrong-recipient')env.REPLACEMENT_RECIPIENT='other@example.com';
 if(scenario==='wrong-original')d.exec("UPDATE ape_replacement_invitation_ledger SET status='provider_accepted'");
 if(scenario==='active-token')d.exec("UPDATE ape_activation_tokens SET revoked_at=NULL");
 const send=async()=>{sends++;return {sent:scenario==='success'}};
 const result=await prepareReplacement(env,send);
 const eligible=['success','failure'].includes(scenario);
 assert.equal(sends,eligible?1:0);
 assert.equal(result.status,scenario==='success'?'provider_accepted':scenario==='failure'?'review_required':scenario==='disabled'?'disabled':'blocked');
 if(eligible){assert.equal((await prepareReplacement(env,send)).status,'blocked');assert.equal(sends,1);assert.equal(d.prepare('SELECT status FROM ape_replacement_invitation_ledger').get().status,'review_required');assert.equal(d.prepare('SELECT count(*) n FROM ape_activation_tokens WHERE revoked_at IS NULL').get().n,scenario==='success'?1:0);}
 console.log('PASS',scenario);
}

// A failed transaction must not leave a partially finalized retry.
{
 const {d,env}=setup();
 d.exec("CREATE TRIGGER fail_finalize BEFORE UPDATE ON ape_replacement_invitation_retry_ledger BEGIN SELECT RAISE(ABORT,'simulated interruption'); END;");
 let sends=0;
 await assert.rejects(prepareReplacement(env,async()=>{sends++;return {sent:false}}));
 assert.equal(d.prepare('SELECT status FROM ape_replacement_invitation_retry_ledger').get().status,'claimed');
 assert.equal(d.prepare('SELECT count(*) n FROM ape_activation_tokens WHERE revoked_at IS NULL').get().n,1);
 assert.equal((await prepareReplacement(env,async()=>{sends++;return {sent:true}})).status,'blocked');
 assert.equal(sends,1);
 console.log('PASS atomic rollback and duplicate prevention');
}
