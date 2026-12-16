import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {issueInvitation,activateInvitation,hashToken} from '../lib/onboarding.mjs';

function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT,contact_email TEXT); INSERT INTO ape_businesses VALUES(18,'approved','pilot@example.invalid'),(19,'approved','other@example.invalid');");
 db.exec(readFileSync(new URL('../docs/phase8-onboarding-foundation.sql',import.meta.url),'utf8'));
 const adapter={prepare(sql){return {bind(...args){return {execute(){return {meta:db.prepare(sql).run(...args)}}}}}},async batch(stmts){db.exec('BEGIN');try{const out=stmts.map(s=>s.execute());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
 return {db,adapter};
}
test('replacement revokes old token and preserves other tenant',async()=>{
 const {db,adapter}=fixture();try{
 const old=await issueInvitation(adapter,18,'pilot@example.invalid');
 const other=await issueInvitation(adapter,19,'other@example.invalid');
 const next=await issueInvitation(adapter,18,'pilot@example.invalid');
 assert.notEqual(old.token,next.token);
 assert.equal(await activateInvitation(adapter,old.token),false);
 assert.equal(await activateInvitation(adapter,next.token),true);
 assert.equal(await activateInvitation(adapter,next.token),false);
 assert.equal(await activateInvitation(adapter,other.token),true);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,3);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens WHERE revoked_at IS NOT NULL').get().n,1);
 assert.equal(await issueInvitation(adapter,18,'pilot@example.invalid'),null);
 }finally{db.close()}
});
test('wrong recipient and rejected business cannot replace or revoke existing token',async()=>{
 const {db,adapter}=fixture();try{
 const old=await issueInvitation(adapter,18,'pilot@example.invalid');
 assert.equal(await issueInvitation(adapter,18,'wrong@example.invalid'),null);
 db.exec("UPDATE ape_businesses SET status='rejected' WHERE id=18");
 assert.equal(await issueInvitation(adapter,18,'pilot@example.invalid'),null);
 assert.equal(await activateInvitation(adapter,old.token),false);
 const row=db.prepare('SELECT token_hash,revoked_at FROM ape_activation_tokens').get();
 assert.equal(row.token_hash,await hashToken(old.token));
 assert.equal(row.revoked_at,null);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,1);
 }finally{db.close()}
});
test('concurrent issuance leaves exactly one usable token; does not establish send deduplication',async()=>{
 const {db,adapter}=fixture();try{
 const results=await Promise.all([issueInvitation(adapter,18,'pilot@example.invalid'),issueInvitation(adapter,18,'pilot@example.invalid')]);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens WHERE revoked_at IS NULL').get().n,1);
 const accepted=await Promise.all(results.map(x=>activateInvitation(adapter,x.token)));
 assert.equal(accepted.filter(Boolean).length,1);
 }finally{db.close()}
});
