import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
// Proposed schema fixture only; not a migration or live endpoint.
test('atomic erasure preserves unrelated tenants and rejects unresolved dispatch',()=>{
 const db=new DatabaseSync(':memory:');
 try {
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE lead(id INTEGER PRIMARY KEY,business INTEGER NOT NULL,paused INTEGER NOT NULL,held INTEGER NOT NULL);
 CREATE TABLE content(id INTEGER PRIMARY KEY,lead_id INTEGER REFERENCES lead(id),body TEXT);
 CREATE TABLE claim(id INTEGER PRIMARY KEY,lead_id INTEGER REFERENCES lead(id),state TEXT NOT NULL);
 CREATE TABLE receipt(id TEXT PRIMARY KEY,business INTEGER NOT NULL);
 INSERT INTO lead VALUES(1,18,1,0),(2,19,1,0),(3,18,1,1);
 INSERT INTO content VALUES(1,1,'fiction A'),(2,2,'fiction B'),(3,3,'fiction C');
 INSERT INTO claim VALUES(1,1,'unknown');`);
 function erase(b,id,request,fail=false){
 db.exec('BEGIN IMMEDIATE');
 try {
 const eligible=db.prepare("SELECT id FROM lead WHERE id=? AND business=? AND paused=1 AND held=0 AND NOT EXISTS(SELECT 1 FROM claim WHERE lead_id=lead.id AND state!='settled')").get(id,b);
 if(!eligible)throw Error('blocked');
 db.prepare('INSERT INTO receipt VALUES(?,?)').run(request,b);
 db.prepare('DELETE FROM content WHERE lead_id=?').run(id);
 if(fail)throw Error('injected');
 db.prepare('DELETE FROM claim WHERE lead_id=?').run(id);
 assert.equal(db.prepare('DELETE FROM lead WHERE id=? AND business=?').run(id,b).changes,1);
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 }
 const snapshot=()=>JSON.stringify(['lead','content','claim','receipt'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY 1').all()));
 let before=snapshot();
 assert.throws(()=>erase(18,1,'r1'),/blocked/);
 assert.throws(()=>erase(18,2,'r2'),/blocked/);
 assert.throws(()=>erase(18,3,'r3'),/blocked/);
 assert.equal(snapshot(),before);
 db.exec("UPDATE claim SET state='settled'");
 before=snapshot();
 assert.throws(()=>erase(18,1,'r1',true),/injected/);
 assert.equal(snapshot(),before);
 erase(18,1,'r1');
 assert.equal(db.prepare('SELECT body FROM content WHERE id=2').get().body,'fiction B');
 assert.equal(db.prepare('SELECT body FROM content WHERE id=3').get().body,'fiction C');
 assert.equal(db.prepare('SELECT count(*) n FROM content WHERE lead_id=1').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM receipt').get().n,1);
 assert.throws(()=>erase(18,1,'r1'),/blocked/);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{db.close()}
});
