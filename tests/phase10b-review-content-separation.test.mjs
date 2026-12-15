import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
// Synthetic design fixture; not a migration or approved retention policy.
test('content erasure leaves immutable review metadata and unrelated content intact',()=>{
 const db=new DatabaseSync(':memory:');
 try{
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE review(id INTEGER PRIMARY KEY,business INTEGER NOT NULL,revision INTEGER NOT NULL,action TEXT NOT NULL);
 CREATE TABLE payload(review_id INTEGER PRIMARY KEY REFERENCES review(id),subject TEXT NOT NULL,body TEXT NOT NULL);
 CREATE TRIGGER immutable_update BEFORE UPDATE ON review BEGIN SELECT RAISE(ABORT,'immutable'); END;
 CREATE TRIGGER immutable_delete BEFORE DELETE ON review BEGIN SELECT RAISE(ABORT,'immutable'); END;
 INSERT INTO review VALUES(1,18,1,'save'),(2,19,1,'save');
 INSERT INTO payload VALUES(1,'fiction A','fiction body A'),(2,'fiction B','fiction body B');`);
 const purge=db.prepare('DELETE FROM payload WHERE review_id IN (SELECT id FROM review WHERE id=? AND business=?)');
 assert.equal(purge.run(2,18).changes,0);
 assert.throws(()=>db.exec("UPDATE review SET action='approve' WHERE id=1"),/immutable/);
 assert.throws(()=>db.exec('DELETE FROM review WHERE id=1'),/immutable/);
 db.exec('BEGIN');
 assert.equal(purge.run(1,18).changes,1);
 db.exec('ROLLBACK');
 assert.equal(db.prepare('SELECT count(*) n FROM payload').get().n,2);
 assert.equal(purge.run(1,18).changes,1);
 assert.equal(purge.run(1,18).changes,0);
 assert.equal(db.prepare('SELECT count(*) n FROM review').get().n,2);
 assert.equal(db.prepare('SELECT body FROM payload WHERE review_id=2').get().body,'fiction body B');
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{db.close()}
});
