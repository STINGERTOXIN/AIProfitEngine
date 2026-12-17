import {Miniflare} from 'miniflare';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {coordinateInvitation} from './coordinate.mjs';
const mf=new Miniflare({workers:['sender-a','sender-b'].map(name=>({
 name,modules:true,scriptPath:'coordinator-worker.mjs',compatibilityDate:'2025-01-01',
 d1Databases:{TEST_DB:'c5c3bb69-e274-4e9e-983b-bb07fb1e607a'}
}))});
const schema=name=>readFileSync(name,'utf8').split('\n').filter(line=>!line.trimStart().startsWith('--')).join('\n').split(';').map(s=>s.trim()).filter(Boolean);
const email=app=>'app'+app+'@example.invalid';
const expires=Math.floor(Date.now()/1000)+86400;
const h=n=>n.toString(16).padStart(64,'0');
try{
 const a=await mf.getWorker('sender-a'),b=await mf.getWorker('sender-b');
 async function call(worker,op,extra={}){
   const r=await worker.fetch('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,...extra})});
   if(!r.ok)throw Error('fixture '+r.status);return r.json();
 }
 const exec=(...statements)=>call(a,'exec',{statements});
 const query=sql=>call(b,'query',{sql});
 const run=(worker,app,n,mode='normal',enabled=true)=>call(worker,'coordinate',{mode,enabled,args:{app,email:email(app),hash:h(n),tokenExpires:expires,source:'direct',leaseId:null}});
 const state=async app=>(await query('SELECT state FROM ape_shared_invitation_claims WHERE application_id='+app))[0]?.state;
 const noRetry=async(app,n)=>assert.deepEqual(await run(b,app,n),{status:'claim_blocked',attempts:0,finished:false});
 await exec(...schema('schema.sql'),...schema('phase8-onboarding-foundation.sql'),...schema('phase8-invitation-recovery.sql'),
   ...Array.from({length:8},(_,i)=>`INSERT INTO ape_businesses(business_name,contact_email,status) VALUES('Synthetic ${i+1}','${email(i+1)}','approved')`));
 // Strict opt-in: no candidate dependency is called on the disabled path or malformed setup.
 let touched=0;
 const forbidden=()=>{touched++;throw Error('unexpected');};
 assert.equal(await coordinateInvitation({enabled:'true',prepare:forbidden,begin:forbidden,transport:forbidden,finish:forbidden}),'disabled');
 assert.equal(await coordinateInvitation({enabled:true,prepare:forbidden}),'configuration_blocked');
 assert.equal(touched,0);
 assert.deepEqual(await run(a,1,1,'normal',false),{status:'disabled',attempts:0,finished:false});
 assert.equal(await state(1),undefined);
 const results=await Promise.all([run(a,1,1),run(b,1,2)]);
 assert.equal(results.reduce((n,r)=>n+r.attempts,0),1);
 assert.deepEqual(results.map(r=>r.status).sort(),['claim_blocked','provider_accepted']);
 assert.equal(await state(1),'accepted');
 // Lost response after intent committed: no send and no replay.
 assert.deepEqual(await run(a,2,3,'lost_prepare'),{status:'review_required',attempts:0,finished:false});
 assert.equal(await state(2),'intent');await noRetry(2,4);
 // Lost response after send CAS committed: no send and no replay.
 assert.deepEqual(await run(a,3,5,'lost_begin'),{status:'review_required',attempts:0,finished:false});
 assert.equal(await state(3),'sending');await noRetry(3,6);
 // Mock provider request is attempted once; receipt lost or rejected is review-only.
 assert.deepEqual(await run(a,4,7,'provider_unknown'),{status:'review_required',attempts:1,finished:true});
 assert.equal(await state(4),'review');await noRetry(4,8);
 assert.deepEqual(await run(a,5,9,'provider_false'),{status:'review_required',attempts:1,finished:true});
 assert.equal(await state(5),'review');await noRetry(5,10);
 // Provider accepted but final persistence is unavailable: no replay.
 assert.deepEqual(await run(a,6,11,'finish_unavailable'),{status:'review_required',attempts:1,finished:false});
 assert.equal(await state(6),'sending');await noRetry(6,12);
 // Provider accepted and final state committed, but caller lost acknowledgement.
 assert.deepEqual(await run(a,7,13,'lost_finish'),{status:'review_required',attempts:1,finished:true});
 assert.equal(await state(7),'accepted');await noRetry(7,14);
 // Quarantine only unresolved claims. Retain all token rows and avoid changing terminal states.
 const before=await query('SELECT token_hash,revoked_at,consumed_at FROM ape_activation_tokens ORDER BY token_hash');
 await exec("UPDATE ape_shared_invitation_claims SET intent_expires=unixepoch()-1");
 assert.equal(await call(b,'quarantine'),3);
 assert.equal(await call(a,'quarantine'),0);
 for(const app of [2,3,4,5,6])assert.equal(await state(app),'review');
 for(const app of [1,7])assert.equal(await state(app),'accepted');
 assert.deepEqual(await query('SELECT token_hash,revoked_at,consumed_at FROM ape_activation_tokens ORDER BY token_hash'),before);
 // Unrelated application remains independently eligible.
 assert.deepEqual(await run(b,8,15),{status:'provider_accepted',attempts:1,finished:true});
 assert.equal(await state(8),'accepted');
 console.log('Candidate coordinator: disabled path, concurrent ownership, lost commits, unknown provider, lost final status, repeated quarantine and isolation passed');
}finally{await mf.dispose();}
