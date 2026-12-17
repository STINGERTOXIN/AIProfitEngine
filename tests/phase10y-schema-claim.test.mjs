// Synthetic SQLite with repository onboarding schemas. No production DB or transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
const schema = name => readFileSync(new URL('../docs/'+name,import.meta.url),'utf8');
function fixture(t){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,contact_email TEXT NOT NULL,status TEXT NOT NULL);");
 db.exec(schema('phase8-onboarding-foundation.sql'));
 db.exec(schema('phase8-invitation-recovery.sql'));
 db.exec(`
 CREATE TABLE legacy(app INTEGER PRIMARY KEY);
 CREATE TABLE proposed_claim(app INTEGER PRIMARY KEY REFERENCES ape_businesses(id),nonce TEXT UNIQUE NOT NULL,state TEXT NOT NULL CHECK(state IN ('intent','review')));
 INSERT INTO ape_businesses VALUES(1,'alpha@example.invalid','approved'),(2,'beta@example.invalid','approved'),(3,'gamma@example.invalid','pending');
 INSERT INTO ape_customer_accounts(application_id,email) VALUES(1,'alpha@example.invalid'),(2,'beta@example.invalid');
 `);
 const hash = ch => ch.repeat(64);
 db.prepare('INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) VALUES(?,?,999)').run(hash('a'),1);
 db.prepare('INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) VALUES(?,?,999)').run(hash('b'),2);
 function attempt(app,nonce,email,newHash) {
   db.exec('BEGIN IMMEDIATE');
   try {
     const won=db.prepare(`INSERT INTO proposed_claim
       SELECT b.id,?,'intent' FROM ape_businesses b
       WHERE b.id=? AND b.status='approved' AND lower(trim(b.contact_email))=lower(trim(?))
       AND NOT EXISTS(SELECT 1 FROM legacy WHERE app=b.id)
       AND NOT EXISTS(SELECT 1 FROM ape_customer_accounts a WHERE a.application_id=b.id AND (a.status!='invited' OR lower(trim(a.email))!=lower(trim(b.contact_email))))
       ON CONFLICT(app) DO NOTHING`).run(nonce,app,email).changes;
     if(won){
       db.prepare('INSERT INTO ape_customer_accounts(application_id,email) SELECT id,contact_email FROM ape_businesses WHERE id=? ON CONFLICT(application_id) DO NOTHING').run(app);
       db.prepare('UPDATE ape_activation_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE account_id=(SELECT id FROM ape_customer_accounts WHERE application_id=?) AND consumed_at IS NULL AND revoked_at IS NULL').run(app);
       assert.equal(db.prepare('INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT ?,id,999 FROM ape_customer_accounts WHERE application_id=?').run(newHash,app).changes,1);
     }
     db.exec('COMMIT'); return won===1;
   }catch(e){db.exec('ROLLBACK');throw e;}
 }
 const snapshot=()=>({
   claims:db.prepare('SELECT * FROM proposed_claim ORDER BY app').all(),
   accounts:db.prepare('SELECT * FROM ape_customer_accounts ORDER BY id').all(),
   tokens:db.prepare('SELECT * FROM ape_activation_tokens ORDER BY token_hash').all(),
 });
 return {db,hash,attempt,snapshot};
}
test('competing path cannot revoke winner token or mutate another account',t=>{
 const f=fixture(t),before=f.snapshot();
 assert.equal(f.attempt(1,'first','alpha@example.invalid',f.hash('c')),true);
 const after=f.snapshot();
 assert.equal(f.attempt(1,'second','alpha@example.invalid',f.hash('d')),false);
 assert.equal(f.attempt(1,'first','alpha@example.invalid',f.hash('d')),false);
 assert.deepEqual(f.snapshot(),after);
 assert.deepEqual(after.tokens.filter(x=>x.account_id===2),before.tokens.filter(x=>x.account_id===2));
 assert.notEqual(after.tokens.find(x=>x.token_hash===f.hash('a')).revoked_at,null);
 assert.equal(after.tokens.find(x=>x.token_hash===f.hash('c')).revoked_at,null);
});
test('unique token failure rolls back ownership and old token revocation',t=>{
 const f=fixture(t),before=f.snapshot();
 assert.throws(()=>f.attempt(1,'first','alpha@example.invalid',f.hash('b')),/UNIQUE constraint failed/);
 assert.deepEqual(f.snapshot(),before);
 assert.equal(f.attempt(1,'retry','alpha@example.invalid',f.hash('c')),true);
});
test('legacy evidence, wrong recipient and pending application reject without mutation',t=>{
 const f=fixture(t);f.db.exec('INSERT INTO legacy VALUES(1)');
 const before=f.snapshot();
 assert.equal(f.attempt(1,'legacy','alpha@example.invalid',f.hash('c')),false);
 assert.equal(f.attempt(2,'wrong','wrong@example.invalid',f.hash('d')),false);
 assert.equal(f.attempt(3,'pending','gamma@example.invalid',f.hash('e')),false);
 assert.deepEqual(f.snapshot(),before);
});
test('changed account recipient and active account reject without mutation',t=>{
 const f=fixture(t);f.db.exec("UPDATE ape_customer_accounts SET email='changed@example.invalid' WHERE application_id=1; UPDATE ape_customer_accounts SET status='active' WHERE application_id=2;");
 const before=f.snapshot();
 assert.equal(f.attempt(1,'mismatch','alpha@example.invalid',f.hash('c')),false);
 assert.equal(f.attempt(2,'active','beta@example.invalid',f.hash('d')),false);
 assert.deepEqual(f.snapshot(),before);
});
test('missing legacy schema fails closed before mutation',t=>{
 const f=fixture(t);f.db.exec('DROP TABLE legacy');const before=f.snapshot();
 assert.throws(()=>f.attempt(1,'missing','alpha@example.invalid',f.hash('c')),/no such table/);
 assert.deepEqual(f.snapshot(),before);
});
