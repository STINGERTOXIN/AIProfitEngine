import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';

// Fictional records and clock only. Not a production policy or migration.
test('retention respects deadline, tenant and legal hold',()=>{
 const db=new DatabaseSync(':memory:');
 try {
 db.exec(`CREATE TABLE payload(id INTEGER PRIMARY KEY, tenant INTEGER NOT NULL, expires INTEGER NOT NULL, held INTEGER NOT NULL CHECK(held IN (0,1)));
 INSERT INTO payload VALUES(1,1,99,0),(2,1,100,0),(3,1,101,0),(4,1,90,1),(5,2,90,0);`);
 const purge=db.prepare('DELETE FROM payload WHERE tenant=? AND expires<=? AND held=0');
 assert.equal(purge.run(1,100).changes,2);
 assert.equal(purge.run(1,100).changes,0);
 assert.deepEqual(db.prepare('SELECT id FROM payload ORDER BY id').all().map(r=>r.id),[3,4,5]);
 } finally {db.close();}
});

test('restore remains quarantined until authoritative deletion ledger is current',()=>{
 const restore=(snapshot,ledger,requiredVersion)=>{
  if (!ledger || !Number.isSafeInteger(ledger.version) || ledger.version!==requiredVersion || !Array.isArray(ledger.deleted)) throw Error('quarantine');
  const keys=new Set(ledger.deleted.map(r=>JSON.stringify([r.tenant,r.id])));
  return snapshot.filter(r=>!keys.has(JSON.stringify([r.tenant,r.id])));
 };
 const snapshot=[{tenant:1,id:1},{tenant:2,id:1},{tenant:1,id:2}];
 assert.throws(()=>restore(snapshot,null,3),/quarantine/);
 assert.throws(()=>restore(snapshot,{version:2,deleted:[]},3),/quarantine/);
 assert.throws(()=>restore(snapshot,{version:3},3),/quarantine/);
 assert.deepEqual(restore(snapshot,{version:3,deleted:[{tenant:1,id:1}]},3),snapshot.slice(1));
});

test('rights request requires active verified same-tenant actor and explicit scope',()=>{
 const authorized=(actor,request)=>actor?.active===true && actor?.verified===true && actor.tenant===request.tenant && actor.subject===request.subject && ['access','erase'].includes(request.kind);
 const actor={active:true,verified:true,tenant:1,subject:7};
 const request={tenant:1,subject:7,kind:'access'};
 assert.equal(authorized(actor,request),true);
 for(const a of [null,{...actor,active:false},{...actor,verified:false},{...actor,tenant:2},{...actor,subject:8}]) assert.equal(authorized(a,request),false);
 assert.equal(authorized(actor,{...request,kind:'all'}),false);
});
