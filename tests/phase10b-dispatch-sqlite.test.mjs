import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
// Disposable prototype only. No runtime imports, network, or production migration.
test('database-backed dispatch pause and drain',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE leads(id INTEGER PRIMARY KEY,business INTEGER NOT NULL,paused INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE claims(id INTEGER PRIMARY KEY,lead INTEGER NOT NULL REFERENCES leads(id),state TEXT NOT NULL CHECK(state IN ('active','unknown','settled')));
 INSERT INTO leads VALUES(1,18,0),(2,19,0);`);
 const claim=db.prepare("INSERT INTO claims(id,lead,state) SELECT ?,id,'active' FROM leads WHERE id=? AND business=? AND paused=0");
 const pause=db.prepare('UPDATE leads SET paused=1 WHERE id=? AND business=?');
 const erase=db.prepare("DELETE FROM leads WHERE id=? AND business=? AND paused=1 AND NOT EXISTS(SELECT 1 FROM claims WHERE lead=leads.id AND state!='settled')");
 assert.equal(claim.run(10,1,19).changes,0);
 assert.equal(claim.run(10,1,18).changes,1);
 assert.equal(pause.run(1,19).changes,0);
 assert.equal(pause.run(1,18).changes,1);
 assert.equal(claim.run(11,1,18).changes,0);
 assert.equal(erase.run(1,18).changes,0);
 db.exec("UPDATE claims SET state='unknown' WHERE id=10");
 assert.equal(erase.run(1,18).changes,0);
 db.exec("UPDATE claims SET state='settled' WHERE id=10");
 db.exec('BEGIN');
 db.exec('DELETE FROM claims WHERE lead=1');
 assert.equal(erase.run(1,18).changes,1);
 db.exec('ROLLBACK');
 assert.equal(db.prepare('SELECT count(*) n FROM claims').get().n,1);
 db.exec('BEGIN');
 db.exec('DELETE FROM claims WHERE lead=1');
 assert.equal(erase.run(1,18).changes,1);
 db.exec('COMMIT');
 assert.equal(claim.run(12,1,18).changes,0);
 assert.equal(claim.run(13,2,19).changes,1);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{db.close()}
});
