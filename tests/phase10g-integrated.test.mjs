import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';

// Synthetic integration model; no production bindings.
test('authenticated restore uses current deletion ledger atomically',()=>{
 const db=new DatabaseSync(':memory:'),key=randomBytes(32);
 try {
 db.exec(`CREATE TABLE checkpoint(tenant INTEGER PRIMARY KEY,version INTEGER);
 CREATE TABLE live(tenant INTEGER,id INTEGER,body TEXT,PRIMARY KEY(tenant,id));
 CREATE TABLE deleted(tenant INTEGER,id INTEGER,PRIMARY KEY(tenant,id));
 INSERT INTO checkpoint VALUES(1,4),(2,1);
 INSERT INTO live VALUES(1,2,'old'),(2,1,'other');
 INSERT INTO deleted VALUES(1,1);`);
 const sign=m=>createHmac('sha256',key).update(JSON.stringify(m)).digest();
 const rows=()=>db.prepare('SELECT * FROM live ORDER BY tenant,id').all();
 const manifest={tenant:1,version:4,rows:[{tenant:1,id:1,body:'deleted'},{tenant:1,id:2,body:'new'}]};
 const tag=sign(manifest),before=rows();
 function restore(m,t,tenant,failAt){
  if(!Buffer.isBuffer(t)||t.length!==32||!timingSafeEqual(t,sign(m))) throw Error('authentication');
  if(m.tenant!==tenant||!Number.isSafeInteger(m.version)||!Array.isArray(m.rows)||!m.rows.every(r=>r.tenant===tenant&&Number.isSafeInteger(r.id)&&typeof r.body==='string')) throw Error('scope');
  db.exec('BEGIN IMMEDIATE');
  try {
   if(db.prepare('SELECT version FROM checkpoint WHERE tenant=?').get(tenant)?.version!==m.version) throw Error('stale');
   db.prepare('DELETE FROM live WHERE tenant=?').run(tenant);
   if(failAt===1) throw Error('interrupted');
   const insert=db.prepare('INSERT INTO live SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM deleted WHERE tenant=? AND id=?)');
   for(const r of m.rows) insert.run(tenant,r.id,r.body,tenant,r.id);
   if(failAt===2) throw Error('interrupted');
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 assert.throws(()=>restore({...manifest,version:5},tag,1),/authentication/);
 assert.throws(()=>restore(manifest,tag,2),/scope/);
 const mixed={...manifest,rows:[{tenant:2,id:1,body:'wrong'}]};
 assert.throws(()=>restore(mixed,sign(mixed),1),/scope/);
 for(const point of [1,2]){assert.throws(()=>restore(manifest,tag,1,point),/interrupted/);assert.deepEqual(rows(),before);}
 restore(manifest,tag,1);
 assert.deepEqual(rows().map(r=>[r.tenant,r.id,r.body]),[[1,2,'new'],[2,1,'other']]);
 db.exec('BEGIN; UPDATE checkpoint SET version=5 WHERE tenant=1; INSERT INTO deleted VALUES(1,2); DELETE FROM live WHERE tenant=1 AND id=2; COMMIT;');
 assert.throws(()=>restore(manifest,tag,1),/stale/);
 const current={...manifest,version:5};
 restore(current,sign(current),1);
 assert.deepEqual(rows().map(r=>r.tenant),[2]);
 }finally{db.close();}
});
