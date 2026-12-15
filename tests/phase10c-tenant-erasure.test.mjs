import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';

test('synthetic scoped erasure fails closed for unauthorized or held records',()=>{
 const db=new DatabaseSync(':memory:');
 try {
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE lead(id INTEGER PRIMARY KEY,business INTEGER NOT NULL,held INTEGER NOT NULL);
 CREATE TABLE payload(lead_id INTEGER PRIMARY KEY REFERENCES lead(id),body TEXT NOT NULL);
 CREATE TABLE operator(id INTEGER PRIMARY KEY,business INTEGER NOT NULL,active INTEGER NOT NULL);
 INSERT INTO lead VALUES(1,18,0),(2,19,0),(3,18,1);
 INSERT INTO payload VALUES(1,'fiction A'),(2,'fiction B'),(3,'fiction C');
 INSERT INTO operator VALUES(1,18,1),(2,18,0),(3,19,1);`);
 const erase=db.prepare(`DELETE FROM payload WHERE lead_id IN
 (SELECT l.id FROM lead l JOIN operator o ON o.business=l.business
 WHERE l.id=? AND l.business=? AND l.held=0 AND o.id=? AND o.active=1)`);
 assert.equal(erase.run(2,18,1).changes,0);
 assert.equal(erase.run(2,19,1).changes,0);
 assert.equal(erase.run(1,18,2).changes,0);
 assert.equal(erase.run(3,18,1).changes,0);
 assert.equal(erase.run(1,18,999).changes,0);
 assert.equal(erase.run(1,18,1).changes,1);
 assert.equal(erase.run(1,18,1).changes,0);
 assert.deepEqual(db.prepare('SELECT lead_id FROM payload ORDER BY lead_id').all().map(r=>r.lead_id),[2,3]);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 } finally {db.close();}
});
