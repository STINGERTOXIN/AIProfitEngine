import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
// Historical source is supplied by CI from the pinned Git revision, never deployed.
const raw=readFileSync(process.env.APE_LEGACY_FIXTURE);
assert.equal(createHash('sha256').update(raw).digest('hex'),'480ac95b4e094217a044db6e7485ce24cefd3a1deeeda28eca1a7b4132b37d34');
// Candidate transformation is test-only and requires exact pinned input.
function replaceOnce(s,from,to){assert.equal(s.split(from).length,2);return s.replace(from,to)}
let candidate=replaceOnce(raw.toString('utf8'),"AND j.status='sent' AND j.attempts=2 AND j.last_error_code IS NULL","AND NOT EXISTS (SELECT 1 FROM ape_shared_invitation_claims c WHERE c.application_id=a.application_id)\n   AND j.status='sent' AND j.attempts=2 AND j.last_error_code IS NULL");
candidate=replaceOnce(candidate,"db.prepare('UPDATE ape_activation_tokens SET revoked_at=unixepoch() WHERE token_hash=? AND revoked_at IS NULL AND consumed_at IS NULL').bind(hash),\n   finalize","finalize");
candidate=replaceOnce(candidate,"result=results[1];","result=results[0];");
candidate=replaceOnce(candidate,"let status='review_required';",`const authorized=await db.prepare(\`UPDATE ape_replacement_invitation_retry_ledger AS l SET status='claimed'
 WHERE l.application_id=18 AND l.claim_id=? AND l.status='claimed'
 AND NOT EXISTS(SELECT 1 FROM ape_shared_invitation_claims c WHERE c.application_id=l.application_id)
 AND EXISTS(SELECT 1 FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id
 JOIN ape_activation_tokens t ON t.account_id=a.id
 WHERE a.application_id=l.application_id AND a.status='invited' AND b.status='approved'
 AND lower(trim(a.email))=lower(?) AND lower(trim(b.contact_email))=lower(?)
 AND t.token_hash=? AND t.revoked_at IS NULL AND t.consumed_at IS NULL AND t.expires_at>unixepoch())
 AND EXISTS(SELECT 1 FROM ape_invitation_delivery_jobs j WHERE j.application_id=l.application_id AND j.status='sent' AND j.attempts=2 AND j.last_error_code IS NULL AND j.lease_id IS NULL AND j.lease_until IS NULL)
 AND EXISTS(SELECT 1 FROM ape_replacement_invitation_ledger o WHERE o.application_id=l.application_id AND o.status='review_required')\`).bind(claim,email,email,hash).run();
 if(authorized.meta.changes!==1){
 await db.prepare("UPDATE ape_replacement_invitation_retry_ledger SET status='review_required',finished_at=CURRENT_TIMESTAMP WHERE application_id=18 AND claim_id=? AND status='claimed'").bind(claim).run();
 return {status:'review_required'};
 }
 let status='review_required';`);
const {prepareReplacement}=await import('data:text/javascript;base64,'+Buffer.from(candidate).toString('base64'));
globalThis.fetch=()=>{throw Error('Network forbidden in fixture')};
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec('PRAGMA foreign_keys=ON');
 for(const p of ['tests/phase11c-d1/schema.sql','docs/phase8-onboarding-foundation.sql','docs/phase8-invitation-recovery.sql'])db.exec(readFileSync(p,'utf8'));
 db.exec(`INSERT INTO ape_businesses(id,business_name,contact_email,status) VALUES(18,'Synthetic','pilot@example.invalid','approved'),(19,'Other','other@example.invalid','approved');
 INSERT INTO ape_customer_accounts(application_id,email) VALUES(18,'pilot@example.invalid'),(19,'other@example.invalid');
 INSERT INTO ape_invitation_delivery_jobs(application_id,status,attempts) VALUES(18,'sent',2);
 INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status) VALUES(18,'original','review_required');
 INSERT INTO ape_invitation_retry_history(application_id,attempts,status,last_error_code,original_updated_at,next_attempt_at) VALUES(18,1,'failed','synthetic','2026-01-01',0);`);
 const adapter={prepare(sql){return {bind(...args){return {execute(){return {meta:db.prepare(sql).run(...args)}},async run(){return this.execute()}}}}},async batch(stmts){db.exec('BEGIN');try{const r=stmts.map(s=>s.execute());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
 const env={DB:adapter,REPLACEMENT_RECIPIENT:'pilot@example.invalid',REPLACEMENT_RETRY_ENABLED:'true',REPLACEMENT_INVITATION_ENABLED:'false',AUTO_INVITATIONS_ENABLED:'false',INVITATION_RECOVERY_ENABLED:'false',ONBOARDING_ENABLED:'true',ONBOARDING_ORIGIN:'https://aiprofitengine.ai',ONBOARDING_ALLOWED_APPLICATION_ID:'18',RESEND_API_KEY:'synthetic',RESEND_FROM_EMAIL:'welcome@aiprofitengine.ai'};
 return {db,env};
}


const mutations=[
 ['changed business email',"UPDATE ape_businesses SET contact_email='changed@example.invalid' WHERE id=18"],
 ['changed account email',"UPDATE ape_customer_accounts SET email='changed@example.invalid' WHERE application_id=18"],
 ['withdrawn approval',"UPDATE ape_businesses SET status='rejected' WHERE id=18"],
 ['expired token',"UPDATE ape_activation_tokens SET expires_at=unixepoch()-1"],
 ['revoked token',"UPDATE ape_activation_tokens SET revoked_at=unixepoch()"],
 ['changed queue',"UPDATE ape_invitation_delivery_jobs SET status='failed' WHERE application_id=18"],
 ['changed original ledger',"UPDATE ape_replacement_invitation_ledger SET status='provider_accepted' WHERE application_id=18"]
];
for(const [label,sql] of mutations)test('post-claim '+label+' blocks transport',async t=>{
 const {db,env}=fixture(t);const batch=env.DB.batch.bind(env.DB);let first=true;
 env.DB.batch=async stmts=>{const r=await batch(stmts);if(first){first=false;db.exec(sql)}return r};
 let calls=0;assert.equal((await prepareReplacement(env,async()=>{calls++;return {sent:true}})).status,'review_required');
 assert.equal(calls,0);assert.equal(db.prepare('SELECT status FROM ape_replacement_invitation_retry_ledger').get().status,'review_required');
 assert.equal((await prepareReplacement(env,async()=>{calls++;return {sent:true}})).status,'blocked');assert.equal(calls,0);
});
test('unchanged recipient permits one simulated transport',async t=>{const {env}=fixture(t);let calls=0;assert.equal((await prepareReplacement(env,async()=>{calls++;return {sent:true}})).status,'provider_accepted');assert.equal(calls,1)});
