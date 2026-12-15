import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';

// Disposable SQLite model only; not D1 production recovery code.
test('restore is atomic and fenced by current checkpoint',()=>{
 const db=new DatabaseSync(':memory:');
 try {
 db.exec(`CREATE TABLE checkpoint(tenant INTEGER PRIMARY KEY, version INTEGER NOT NULL);
 CREATE TABLE live(tenant INTEGER,id INTEGER,body TEXT,PRIMARY KEY(tenant,id));
 CREATE TABLE deleted(tenant INTEGER,id INTEGER,PRIMARY KEY(tenant,id));
 INSERT INTO checkpoint VALUES(1,3),(2,1);
 INSERT INTO live VALUES(1,2,'old'),(2,1,'other');
 INSERT INTO deleted VALUES(1,1);`);
 const rows=()=>db.prepare('SELECT * FROM live ORDER BY tenant,id').all();
 const before=rows();
 function restore(tenant,version,snapshot,fail=false){
  db.exec('BEGIN IMMEDIATE');
  try {
   if(db.prepare('SELECT version FROM checkpoint WHERE tenant=?').get(tenant)?.version!==version) throw Error('stale');
   if(!snapshot.every(r=>r.tenant===tenant && Number.isSafeInteger(r.id))) throw Error('scope');
   db.prepare('DELETE FROM live WHERE tenant=?').run(tenant);
   const insert=db.prepare('INSERT INTO live SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM deleted WHERE tenant=? AND id=?)');
   for(const r of snapshot) insert.run(tenant,r.id,r.body,tenant,r.id);
   if(fail) throw Error('interrupted');
   db.exec('COMMIT');
  } catch(e){db.exec('ROLLBACK');throw e;}
 }
 const snapshot=[{tenant:1,id:1,body:'deleted'},{tenant:1,id:2,body:'restored'}];
 assert.throws(()=>restore(1,2,snapshot),/stale/);
 assert.throws(()=>restore(1,3,[{tenant:2,id:1,body:'wrong'}]),/scope/);
 assert.throws(()=>restore(1,3,snapshot,true),/interrupted/);
 assert.deepEqual(rows(),before);
 assert.throws(()=>restore(1,3,[snapshot[1],snapshot[1]]),/UNIQUE/);
 assert.deepEqual(rows(),before);
 restore(1,3,snapshot);
 assert.deepEqual(rows().map(r=>[r.tenant,r.id,r.body]),[[1,2,'restored'],[2,1,'other']]);
 db.exec('UPDATE checkpoint SET version=4 WHERE tenant=1; INSERT INTO deleted VALUES(1,2); DELETE FROM live WHERE tenant=1 AND id=2;');
 assert.throws(()=>restore(1,3,snapshot),/stale/);
 restore(1,4,snapshot);
 assert.deepEqual(rows().map(r=>r.tenant),[2]);
 } finally {db.close();}
});
