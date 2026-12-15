import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';

// Disposable fixture only; not a production migration.
test('legacy review copy preserves revisions and rolls back on copy failure',()=>{
 const db=new DatabaseSync(':memory:');
 try {
 db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE legacy(draft_id INTEGER, revision INTEGER, actor INTEGER NOT NULL, action TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(draft_id,revision));
 INSERT INTO legacy VALUES(1,1,10,'save','fiction A','body A'),(1,2,10,'approve','fiction B','body B'),(2,1,20,'save','fiction C','body C');
 CREATE TABLE metadata(draft_id INTEGER,revision INTEGER,actor INTEGER NOT NULL,action TEXT NOT NULL,PRIMARY KEY(draft_id,revision));
 CREATE TABLE payload(draft_id INTEGER,revision INTEGER,subject TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(draft_id,revision),FOREIGN KEY(draft_id,revision) REFERENCES metadata(draft_id,revision));
 CREATE TRIGGER metadata_no_update BEFORE UPDATE ON metadata BEGIN SELECT RAISE(ABORT,'immutable'); END;
 CREATE TRIGGER metadata_no_delete BEFORE DELETE ON metadata BEGIN SELECT RAISE(ABORT,'immutable'); END;`);
 const copy=()=>db.exec('INSERT INTO metadata SELECT draft_id,revision,actor,action FROM legacy; INSERT INTO payload SELECT draft_id,revision,subject,body FROM legacy;');
 db.exec("CREATE TRIGGER fail_copy BEFORE INSERT ON payload WHEN NEW.revision=2 BEGIN SELECT RAISE(ABORT,'injected'); END; BEGIN;");
 assert.throws(copy,/injected/);
 db.exec('ROLLBACK; DROP TRIGGER fail_copy;');
 const count=t=>db.prepare('SELECT count(*) n FROM '+t).get().n;
 assert.equal(count('metadata'),0); assert.equal(count('payload'),0); assert.equal(count('legacy'),3);
 db.exec('BEGIN;'); copy(); db.exec('COMMIT;');
 assert.equal(count('metadata'),3); assert.equal(count('payload'),3);
 assert.deepEqual(db.prepare('SELECT * FROM legacy ORDER BY draft_id,revision').all(),db.prepare('SELECT m.*,p.subject,p.body FROM metadata m JOIN payload p USING(draft_id,revision) ORDER BY draft_id,revision').all());
 assert.throws(()=>db.exec("UPDATE metadata SET action='save' WHERE revision=2"),/immutable/);
 assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 } finally {db.close();}
});
