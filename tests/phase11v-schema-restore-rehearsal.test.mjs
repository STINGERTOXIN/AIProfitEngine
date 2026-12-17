// Disposable SQLite migration/restore rehearsal ONLY. Never point at a real database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const fixture=readFileSync(new URL('./phase11c-d1/schema.sql',import.meta.url),'utf8');
const statements=fixture.split('\n').filter(l=>!l.trimStart().startsWith('--')).join('\n').split(';').map(s=>s.trim()).filter(Boolean);
const proposed=statements.filter(s=>s.startsWith('CREATE TABLE ape_shared_invitation_claims '));
assert.equal(proposed.length,1);
const baselineSQL=[...statements.filter(s=>!proposed.includes(s)),
 ...['phase8-onboarding-foundation.sql','phase8-invitation-recovery.sql'].map(name=>readFileSync(new URL('../docs/'+name,import.meta.url),'utf8'))];
const shared='ape_shared_invitation_claims';
const hash=n=>n.toString(16).padStart(64,'0');
function init(db){
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=0');
 for(const sql of baselineSQL)db.exec(sql);
}
function schema(db){
 return db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND tbl_name!=? ORDER BY type,name").all(shared);
}
const ref=new DatabaseSync(':memory:');init(ref);const expectedSchema=schema(ref);ref.close();
function preflight(db){
 // Exact fixture shape, not a production schema validator. Real D1 requires separate evidence.
 assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name=? OR tbl_name=?").get(shared,shared).n,0,'shared table or dependent object already exists');
 assert.deepEqual(schema(db),expectedSchema,'fixture schema drift');
 assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys,1,'foreign keys disabled');
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[],'foreign-key violations');
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok','integrity failure');
}
function snapshot(db){
 const objects=schema(db);
 const rows=Object.fromEntries(objects.filter(x=>x.type==='table').map(x=>[x.name,db.prepare('SELECT * FROM "'+x.name+'" ORDER BY rowid').all()]));
 if(db.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='sqlite_sequence'").get().n)rows.sqlite_sequence=db.prepare('SELECT * FROM sqlite_sequence ORDER BY name').all();
 return {objects,rows};
}
function rehearsal(db,{injectFailure=false}={}){
 db.exec('BEGIN IMMEDIATE');
 try{
  preflight(db);
  const before=snapshot(db);
  db.exec(proposed[0]);
  if(injectFailure){
   // Deliberate synthetic transaction fault; verify both schema and data roll back.
   db.exec("UPDATE ape_invitation_delivery_jobs SET last_error_code='synthetic-interruption'");
   throw Error('injected migration interruption');
  }
  assert.deepEqual(snapshot(db),before,'existing schema/data changed');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function seed(db){
 db.exec("INSERT INTO ape_businesses(business_name,contact_email,status) VALUES ('Synthetic A','a@example.invalid','approved'),('Synthetic B','b@example.invalid','approved'),('Synthetic C','c@example.invalid','pending'),('Synthetic D','d@example.invalid','approved')");
 db.exec("INSERT INTO ape_customer_accounts(application_id,email,status) VALUES (1,'a@example.invalid','invited'),(2,'b@example.invalid','active')");
 const token=db.prepare("INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at,revoked_at,consumed_at) VALUES (?,?,unixepoch()+600,?,?)");
 token.run(hash(1),1,null,null);token.run(hash(2),1,'2026-01-01',null);token.run(hash(3),2,null,'2026-01-01');
 db.exec("INSERT INTO ape_invitation_delivery_jobs(application_id,status,attempts,lease_id,lease_until,last_error_code) VALUES (1,'sent',2,NULL,NULL,NULL),(2,'failed',1,NULL,NULL,'delivery_review_required'),(4,'processing',1,'test-lease',0,NULL)");
 db.exec("INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status) VALUES (1,'legacy-1','review_required')");
 db.exec("INSERT INTO ape_replacement_invitation_retry_ledger(application_id,claim_id,status) VALUES (1,'retry-1','provider_accepted')");
 db.exec("INSERT INTO ape_invitation_retry_history(application_id,attempts,status,last_error_code,original_updated_at,next_attempt_at) VALUES (2,1,'failed','ambiguous','2026-01-01',0)");
}
function memory(t){
 const db=new DatabaseSync(':memory:');init(db);seed(db);t.after(()=>db.close());return db;
}
const exists=db=>db.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name=?").get(shared).n===1;
function claim(db,app,id,source='direct',lease=null,state='intent',tokenHash=hash(99)){
 return db.prepare("INSERT INTO ape_shared_invitation_claims(application_id,claim_id,source,lease_id,token_hash,state,intent_expires) VALUES(?,?,?,?,?,?,unixepoch()+300)").run(app,id,source,lease,tokenHash,state);
}
test('additive fixture migration preserves all previous schema, rows, history and sequence',t=>{
 const db=memory(t), before=snapshot(db);rehearsal(db);assert.ok(exists(db));
 assert.deepEqual(snapshot(db),before);assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_shared_invitation_claims').get().n,0);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 // Candidate constraints survive creation; these are synthetic schema checks, not authorization semantics.
 assert.throws(()=>claim(db,3,'bad-state','direct',null,'unexpected'));
 assert.throws(()=>claim(db,3,'bad-lease','direct','unexpected'));
 assert.throws(()=>claim(db,3,'bad-recovery','recovery',null));
 assert.throws(()=>claim(db,3,'bad-hash','direct',null,'intent','short'));
 assert.throws(()=>claim(db,99,'orphan'));
 assert.equal(claim(db,3,'synthetic-claim').changes,1);
 assert.throws(()=>claim(db,3,'duplicate-app'));
 assert.throws(()=>claim(db,4,'synthetic-claim'));
 assert.deepEqual(snapshot(db),before);
});
test('interrupted additive fixture migration rolls back DDL and synthetic data',t=>{
 const db=memory(t),before=snapshot(db);
 assert.throws(()=>rehearsal(db,{injectFailure:true}),/injected migration interruption/);
 assert.equal(exists(db),false);assert.deepEqual(snapshot(db),before);
 rehearsal(db);assert.ok(exists(db));assert.deepEqual(snapshot(db),before);
});
for(const [label,mutate] of [
 ['missing ledger',db=>db.exec('DROP TABLE ape_replacement_invitation_retry_ledger')],
 ['unexpected legacy shape',db=>db.exec('ALTER TABLE ape_invitation_retry_history ADD COLUMN unexpected TEXT')],
 ['missing queue index',db=>db.exec('DROP INDEX ape_invitation_delivery_due_idx')],
 ['preexisting claim table',db=>db.exec('CREATE TABLE ape_shared_invitation_claims (wrong INTEGER)')],
 ['disabled foreign keys',db=>db.exec('PRAGMA foreign_keys=OFF')],
 ['orphaned row',db=>{db.exec("PRAGMA foreign_keys=OFF; INSERT INTO ape_invitation_delivery_jobs(application_id) VALUES(999); PRAGMA foreign_keys=ON");}]
]){
 test('preflight refuses '+label+' without more mutation',t=>{
  const db=memory(t);mutate(db);const before=snapshot(db),had=exists(db);
  assert.throws(()=>rehearsal(db));assert.deepEqual(snapshot(db),before);assert.equal(exists(db),had);
 });
}
test('restore rehearsal uses private disposable pre-migration copy, never drops live history',t=>{
 const dir=mkdtempSync(join(tmpdir(),'ape-local-restore-'));const source=join(dir,'source.sqlite'),backup=join(dir,'backup.sqlite'),restored=join(dir,'restored.sqlite');
 const db=new DatabaseSync(source);let restore,backupDb;
 t.after(()=>{restore?.close();backupDb?.close();db.close();rmSync(dir,{recursive:true,force:true});});
 init(db);seed(db);const before=snapshot(db);
 db.prepare('VACUUM INTO ?').run(backup);
 backupDb=new DatabaseSync(backup,{readOnly:true});
 assert.deepEqual(snapshot(backupDb),before);assert.equal(exists(backupDb),false);
 assert.equal(backupDb.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 rehearsal(db);claim(db,3,'synthetic-claim');
 db.exec("UPDATE ape_invitation_delivery_jobs SET status='failed',lease_id=NULL,lease_until=NULL,last_error_code='test-review' WHERE application_id=4");
 assert.notDeepEqual(snapshot(db),before);assert.ok(exists(db));
 copyFileSync(backup,restored);restore=new DatabaseSync(restored);
 restore.exec('PRAGMA foreign_keys=ON');
 assert.deepEqual(snapshot(restore),before);assert.equal(exists(restore),false);
 assert.equal(restore.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 assert.deepEqual(restore.prepare('PRAGMA foreign_key_check').all(),[]);
 assert.ok(exists(db)); // original disposable source not overwritten
});
test('separate local connections cannot observe uncommitted DDL or write during the migration lock',t=>{
 const dir=mkdtempSync(join(tmpdir(),'ape-local-lock-'));const filename=join(dir,'fixture.sqlite');
 const a=new DatabaseSync(filename),b=new DatabaseSync(filename);
 t.after(()=>{a.close();b.close();rmSync(dir,{recursive:true,force:true});});
 a.exec('PRAGMA journal_mode=WAL');init(a);seed(a);b.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=0');
 const before=snapshot(b);
 a.exec('BEGIN IMMEDIATE');preflight(a);a.exec(proposed[0]);
 assert.equal(exists(a),true);assert.equal(exists(b),false);
 assert.throws(()=>b.exec("UPDATE ape_invitation_delivery_jobs SET last_error_code='attempted concurrent write'"),/locked|busy/i);
 a.exec('ROLLBACK');assert.equal(exists(b),false);assert.deepEqual(snapshot(b),before);
 rehearsal(a);assert.equal(exists(b),true);assert.deepEqual(snapshot(b),before);
});
