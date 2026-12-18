import {Miniflare} from 'miniflare';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const mf=new Miniflare({workers:['direct','recovery'].map(name=>({
 name,modules:true,scriptPath:'worker.mjs',compatibilityDate:'2025-01-01',
 d1Databases:{TEST_DB:'b565c539-7f2a-4bd3-9180-29acdf4b2a80'}
}))});
const schema=name=>readFileSync(name,'utf8').split('\n').filter(line=>!line.trimStart().startsWith('--')).join('\n').split(';').map(s=>s.trim()).filter(Boolean);
const h=n=>n.toString(16).padStart(64,'0');
const email=app=>'app'+app+'@example.invalid';
const expires=Math.floor(Date.now()/1000)+86400;
try{
 const a=await mf.getWorker('direct'),b=await mf.getWorker('recovery');
 async function call(worker,op,extra={}){
   const r=await worker.fetch('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,...extra})});
   if(!r.ok)throw Error('fixture '+r.status);
   return r.json();
 }
 const exec=(...statements)=>call(a,'exec',{statements});
 const query=(sql,w=b)=>call(w,'query',{sql});
 const prepare=(w,app,n,source='direct',leaseId=null,extra={})=>call(w,'prepare',{args:{app,email:email(app),hash:h(n),tokenExpires:expires,source,leaseId,...extra}});
 const begin=(w,app,claimId,extra={})=>call(w,'begin',{args:{app,claimId,email:email(app),...extra}});
 const finish=(w,app,claimId,outcome)=>call(w,'finish',{args:{app,claimId,outcome}});
 const claim=async app=>(await query('SELECT state FROM ape_shared_invitation_claims WHERE application_id='+app))[0]?.state;
 const job=async app=>(await query('SELECT status,lease_id,last_error_code FROM ape_invitation_delivery_jobs WHERE application_id='+app))[0];
 const tokens=app=>query('SELECT t.token_hash,t.revoked_at,t.consumed_at FROM ape_activation_tokens t JOIN ape_customer_accounts a ON a.id=t.account_id WHERE a.application_id='+app+' ORDER BY t.token_hash');
 const seedJob=(app,lease='lease-'+app,until='unixepoch()+600',attempts=1)=>`INSERT INTO ape_invitation_delivery_jobs(application_id,status,attempts,lease_id,lease_until) VALUES(${app},'processing',${attempts},'${lease}',${until})`;
 await exec(...schema('schema.sql'),...schema('phase8-onboarding-foundation.sql'),...schema('phase8-invitation-recovery.sql'),
   ...Array.from({length:16},(_,i)=>`INSERT INTO ape_businesses(business_name,contact_email,status) VALUES('Synthetic ${i+1}','${email(i+1)}','${i===8?'pending':'approved'}')`),
   seedJob(2),seedJob(3,'expired','unixepoch()-1'),seedJob(4),seedJob(5),seedJob(6),
   seedJob(10,'second-attempt','unixepoch()+600',2),seedJob(13),seedJob(16),
   `INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status) VALUES(7,'legacy-7','review_required')`,
   `INSERT INTO ape_replacement_invitation_retry_ledger(application_id,claim_id,status) VALUES(7,'retry-7','provider_accepted')`,
   `INSERT INTO ape_invitation_retry_history(application_id,attempts,status,last_error_code,original_updated_at,next_attempt_at) VALUES(8,1,'failed','previous','2026-01-01',0)`,
   `INSERT INTO ape_customer_accounts(application_id,email) VALUES(11,'${email(11)}'),(12,'${email(12)}')`,
   `INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT '${h(100)}',id,unixepoch()+600 FROM ape_customer_accounts WHERE application_id=11`,
   `INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT '${h(101)}',id,unixepoch()-100 FROM ape_customer_accounts WHERE application_id=12`
 );
 assert.equal((await query('SELECT COUNT(*) AS n FROM ape_businesses'))[0].n,16);
 // Direct competitors; one persisted intent and one send authorization across workers.
 const wins=await Promise.all([prepare(a,1,1),prepare(b,1,2)]);
 assert.equal(wins.filter(Boolean).length,1);
 const id=wins.find(Boolean).claimId;
 assert.equal((await tokens(1)).length,1);
 assert.deepEqual((await Promise.all([begin(a,1,id),begin(b,1,id)])).sort(),[false,true]);
 assert.equal(await begin(a,1,id),false);
 assert.equal(await finish(b,1,'wrong','accepted'),null);
 assert.equal(await finish(b,1,id,'accepted'),'accepted');
 assert.equal(await finish(a,1,id,'unknown'),null);
 assert.equal(await prepare(a,1,3),null);
 // Job-bound path: direct cannot bypass an existing job; stale/wrong lease cannot claim.
 assert.equal(await prepare(a,2,4),null);
 assert.equal(await prepare(b,2,4,'recovery','wrong'),null);
 const recs=await Promise.all([prepare(a,2,4,'recovery','lease-2'),prepare(b,2,5,'recovery','lease-2')]);
 assert.equal(recs.filter(Boolean).length,1);
 const rec=recs.find(Boolean).claimId;
 assert.equal(await begin(b,2,rec),true);
 assert.equal(await finish(a,2,rec,'accepted'),'accepted');
 assert.deepEqual(await job(2),{status:'sent',lease_id:null,last_error_code:null});
 assert.equal(await prepare(b,3,6,'recovery','expired'),null);
 assert.equal(await prepare(b,10,7,'recovery','second-attempt'),null);
 assert.equal(await claim(3),undefined);
 // An accepted response after lease replacement must never overwrite the new lease.
 const stale=(await prepare(a,4,8,'recovery','lease-4')).claimId;
 assert.equal(await begin(a,4,stale),true);
 await exec("UPDATE ape_invitation_delivery_jobs SET lease_id='new-owner' WHERE application_id=4");
 assert.equal(await finish(b,4,stale,'accepted'),'review');
 assert.equal((await job(4)).lease_id,'new-owner');
 assert.equal(await prepare(b,4,9,'recovery','new-owner'),null);
 // Expired owner before sending; quarantine leaves token intact and releases only matching lease.
 const timeout=(await prepare(a,5,10,'recovery','lease-5')).claimId;
 const preserved=await tokens(5);
 await exec("UPDATE ape_invitation_delivery_jobs SET lease_until=unixepoch()-1 WHERE application_id=5");
 assert.equal(await begin(b,5,timeout),false);
 // Unknown transport result is terminal review, not retry.
 const unknown=(await prepare(a,6,11,'recovery','lease-6')).claimId;
 assert.equal(await begin(a,6,unknown),true);
 assert.equal(await finish(b,6,unknown,'unknown'),'review');
 assert.equal((await job(6)).status,'failed');
 assert.equal(await prepare(a,6,12,'recovery','lease-6'),null);
 assert.equal(await call(b,'quarantine'),1);
 assert.equal(await claim(5),'review');
 assert.equal((await job(5)).status,'failed');
 assert.deepEqual(await tokens(5),preserved);
 assert.equal(await call(a,'quarantine'),0);
 // Both real-named legacy ledgers and historical retry evidence block opening a claim.
 for(const app of [7,8,9,11])assert.equal(await prepare(a,app,20+app),null);
 // A token constraint violation rolls back the claim and the expired previous token's revocation.
 const old=await tokens(12);
 await assert.rejects(prepare(a,12,100));
 assert.equal(await claim(12),undefined);
 assert.deepEqual(await tokens(12),old);
 const valid=(await prepare(b,12,30)).claimId;
 assert.equal(await claim(12),'intent');
 assert.equal(await begin(a,12,valid,{email:'wrong@example.invalid'}),false);
 // A legacy writer after preparation but before transport blocks the authorization.
 const late=(await prepare(a,13,31,'recovery','lease-13')).claimId;
 await exec("INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status) VALUES(13,'late-legacy','claimed')");
 assert.equal(await begin(b,13,late),false);
 // Simulated recipient/status changes are rechecked before authorizing transport.
 const changed=(await prepare(a,14,32)).claimId;
 await exec("UPDATE ape_businesses SET contact_email='changed@example.invalid' WHERE id=14");
 assert.equal(await begin(b,14,changed),false);
 const prior=(await prepare(a,16,33,'recovery','lease-16')).claimId;
 assert.equal(await begin(a,16,prior),true);
 await exec("UPDATE ape_shared_invitation_claims SET intent_expires=unixepoch()-1 WHERE application_id=16");
 assert.equal(await call(b,'quarantine'),1);
 assert.equal(await finish(a,16,prior,'accepted'),null);
 assert.equal((await job(16)).status,'failed');
 // Exercise the actual composed runtime candidate with disposable D1 and synthetic transport.
 await exec(...[17,18,19].map(app=>`INSERT INTO ape_businesses(business_name,contact_email,status) VALUES('Synthetic ${app}','${email(app)}','approved')`));
 const service=(w,app,accepted=true,enabled=true)=>call(w,'service',{args:{app,email:email(app),source:'direct',accepted,enabled}});
 assert.deepEqual(await service(a,17,true,false),{state:'disabled',sends:0});
 assert.equal(await claim(17),undefined);
 const deliveries=await Promise.all([service(a,17),service(b,17)]);
 assert.equal(deliveries.reduce((n,x)=>n+x.sends,0),1);
 assert.equal(await claim(17),'accepted');
 assert.equal((await tokens(17)).length,1);
 assert.deepEqual(await service(a,18,false),{state:'review_required',sends:1});
 assert.equal(await claim(18),'review');
 assert.equal((await tokens(18))[0].revoked_at,null);
 assert.equal((await service(b,18)).sends,0);
 assert.equal(await claim(19),undefined);
 // Actual inactive caller boundary with injected authorization and fake delivery.
 await exec(...schema('shared-queue-fixture.sql'),
   ...[20,21,22,23,24,25,26].map(app=>`INSERT INTO ape_businesses(business_name,contact_email,status) VALUES('Demo','${email(app)}','approved')`));
 const origin='https://aiprofitengine.ai';
 const dispatch=(worker,app,action,config={},extra={})=>call(worker,'dispatch',{args:{
   input:{app,action,requestOrigin:origin},expected:email(app),allowed:true,
   config:{SHARED_INVITATIONS_ENABLED:'true',ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',
    ONBOARDING_ALLOWED_APPLICATION_ID:String(app),ONBOARDING_ORIGIN:origin,
    REPLACEMENT_INVITATION_ENABLED:'false',REPLACEMENT_RETRY_ENABLED:'false',
    INVITATION_RECOVERY_ENABLED:'true',INVITATION_MAX_ATTEMPTS:'1',...config},...extra
 }});
 const blocked={state:'policy_blocked',sends:0};
 for(const action of ['replacement','retry','invalid'])
   assert.deepEqual(await dispatch(a,20,action),blocked);
 assert.deepEqual(await dispatch(a,20,'direct',{ONBOARDING_ALLOWED_APPLICATION_ID:'020'}),blocked);
 assert.deepEqual(await dispatch(a,20,'direct',{}, {allowed:false}),blocked);
 assert.deepEqual(await dispatch(a,20,'direct',{}, {input:{app:20,action:'direct'}}),blocked);
 for(const settings of [{SHARED_INVITATIONS_ENABLED:undefined},{REPLACEMENT_RETRY_ENABLED:'true'}])
   assert.deepEqual(await dispatch(a,20,'direct',settings),{state:'disabled',sends:0});
 assert.equal(await claim(20),undefined);
 const race=await Promise.all([dispatch(a,20,'direct'),dispatch(b,20,'enqueue')]);
 assert.equal(race.filter(r=>r.state==='claim_blocked').length,1);
 assert.equal(race[0].sends+race[1].sends+(await dispatch(b,20,'controlled')).sends,1);
 for(const app of [21,22,23,24,25])
   assert.deepEqual(await dispatch(a,app,'enqueue'),{state:'queued',sends:0});
 for(const budget of [undefined,'0','01','6',1])
   assert.deepEqual(await dispatch(b,21,'scheduled',{INVITATION_MAX_ATTEMPTS:budget}),{state:'configuration_blocked',sends:0});
 const attempts=await Promise.all([dispatch(a,21,'scheduled'),dispatch(b,21,'standalone')]);
 assert.equal(attempts.reduce((sum,r)=>sum+r.sends,0),1);
 assert.equal((await job(21)).status,'sent');
 await exec("UPDATE ape_businesses SET contact_email='changed@example.invalid' WHERE id=22",
            "INSERT INTO ape_invitation_delivery_jobs(application_id) VALUES(26)");
 for(const app of [22,26]){
   assert.deepEqual(await dispatch(b,app,'controlled',{}, {expected:app===22?'changed@example.invalid':email(app)}),
    {state:'claim_blocked',sends:0});
   assert.equal((await job(app)).status,'pending');
 }
 assert.deepEqual(await dispatch(b,23,'standalone',{}, {unknown:true}),{state:'review_required',sends:1});
 assert.equal((await tokens(23))[0].revoked_at,null);
 assert.equal((await job(23)).status,'failed');
 assert.equal((await dispatch(a,23,'controlled')).sends,0);
 assert.deepEqual(await dispatch(a,24,'controlled'),{state:'provider_accepted',sends:1});
 // Missing actual ledger schema fails closed before touching the remaining application.
 await exec("DROP TABLE ape_replacement_invitation_retry_ledger");
 await assert.rejects(prepare(b,15,34));
 assert.deepEqual(await dispatch(a,25,'scheduled'),{state:'review_required',sends:0});
 assert.equal(await claim(15),undefined);
 assert.deepEqual(await tokens(15),[]);
 console.log('Shared claim protocol: confirmed schema, job fences, atomic intent, send CAS, terminal states and rollback passed');
}finally{await mf.dispose();}
