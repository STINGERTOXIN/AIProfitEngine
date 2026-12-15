import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomBytes,timingSafeEqual,createHash} from 'node:crypto';

// Test-only protocol. No production keys, data, or recovery operations.
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sign=(manifest,key)=>createHmac('sha256',key).update(JSON.stringify(manifest)).digest('hex');
function recover(snapshot,manifest,tag,key,checkpoint){
 if (!manifest || !checkpoint || !/^[a-f0-9]{64}$/.test(tag??'')) throw Error('quarantine');
 if (!timingSafeEqual(Buffer.from(tag,'hex'),Buffer.from(sign(manifest,key),'hex'))) throw Error('quarantine');
 if (!Number.isSafeInteger(manifest.version) || manifest.version!==checkpoint.version ||
 manifest.tenant!==checkpoint.tenant || digest(manifest)!==checkpoint.manifestDigest ||
 digest(snapshot)!==manifest.snapshotDigest || !Array.isArray(manifest.deleted) ||
 !Array.isArray(snapshot)) throw Error('quarantine');
 if (!snapshot.every(r=>r.tenant===checkpoint.tenant && Number.isSafeInteger(r.id)) ||
 !manifest.deleted.every(id=>Number.isSafeInteger(id))) throw Error('quarantine');
 const deleted=new Set(manifest.deleted);
 return snapshot.filter(r=>!deleted.has(r.id));
}
test('authenticated recovery rejects tampering, stale manifests and wrong tenant',()=>{
 const key=randomBytes(32);
 const snapshot=[{tenant:1,id:1},{tenant:1,id:2}];
 const manifest={version:3,tenant:1,snapshotDigest:digest(snapshot),deleted:[1]};
 const checkpoint={version:3,tenant:1,manifestDigest:digest(manifest)};
 const tag=sign(manifest,key);
 assert.deepEqual(recover(snapshot,manifest,tag,key,checkpoint),[snapshot[1]]);
 assert.throws(()=>recover(snapshot,{...manifest,deleted:[]},tag,key,checkpoint),/quarantine/);
 assert.throws(()=>recover(snapshot,manifest,tag,randomBytes(32),checkpoint),/quarantine/);
 assert.throws(()=>recover(snapshot,manifest,tag,key,{...checkpoint,version:4}),/quarantine/);
 assert.throws(()=>recover(snapshot,manifest,tag,key,{...checkpoint,tenant:2}),/quarantine/);
 assert.throws(()=>recover([...snapshot,{tenant:1,id:3}],manifest,tag,key,checkpoint),/quarantine/);
 assert.throws(()=>recover(snapshot,manifest,'bad',key,checkpoint),/quarantine/);
 assert.throws(()=>recover(snapshot,manifest,tag,key,null),/quarantine/);
 const alternate={...manifest,deleted:[]};
 assert.throws(()=>recover(snapshot,alternate,sign(alternate,key),key,checkpoint),/quarantine/);
});
test('even signed mixed-tenant snapshots remain quarantined',()=>{
 const key=randomBytes(32), snapshot=[{tenant:2,id:1}];
 const manifest={version:1,tenant:1,snapshotDigest:digest(snapshot),deleted:[]};
 assert.throws(()=>recover(snapshot,manifest,sign(manifest,key),key,{version:1,tenant:1,manifestDigest:digest(manifest)}),/quarantine/);
});
