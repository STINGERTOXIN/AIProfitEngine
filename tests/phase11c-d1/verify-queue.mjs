// Isolated queue/claim coordination. CI uses two named Miniflare Workers.
// --sqlite is an additional local file-backed two-connection SQL model, not a D1 substitute.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const schema=name=>{
 const local=new URL(name,import.meta.url),docs=new URL('../../docs/'+name,import.meta.url);
 return readFileSync(existsSync(local)?local:docs,'utf8').split('\n').filter(line=>!line.trimStart().startsWith('--')).join('\n').split(';').map(s=>s.trim()).filter(Boolean);
};
const email=app=>'app'+app+'@example.invalid';
const h=n=>n.toString(16).padStart(64,'0');
const expires=Math.floor(Date.now()/1000)+86400;
const fixture=process.argv.includes('--sqlite')?await sqliteFixture():await miniflareFixture();
const {a,b,dispose}=fixture;
const exec=(...statements)=>a('exec',{statements});
const query=(sql,w=b)=>w('query',{sql});
const enqueue=(w,app,extra={})=>w('enqueue',{args:{enabled:true,app,email:email(app),...extra}});
const lease=(w,app,extra={})=>w('lease',{args:{enabled:true,app,email:email(app),budget:'2',...extra}});
const prepare=(w,app,n,source='direct',leaseId=null)=>w('prepare',{args:{app,email:email(app),hash:h(n),tokenExpires:expires,source,leaseId}});
const begin=(w,app,claimId)=>w('begin',{args:{app,claimId,email:email(app)}});
const finish=(w,app,claimId,outcome='accepted')=>w('finish',{args:{app,claimId,outcome}});
const job=async app=>(await query('SELECT status,attempts,lease_id,last_error_code FROM ape_invitation_delivery_jobs WHERE application_id='+app))[0];
const claim=async app=>(await query('SELECT state FROM ape_shared_invitation_claims WHERE application_id='+app))[0]?.state;
const tokenCount=async app=>(await query('SELECT COUNT(*) n FROM ape_activation_tokens t JOIN ape_customer_accounts a ON a.id=t.account_id WHERE a.application_id='+app))[0].n;
async function finishRecovery(app,id,n){
 const p=(await prepare(b,app,n,'recovery',id)).claimId;
 assert.equal(await begin(a,app,p),true);
 assert.equal(await finish(b,app,p),'accepted');
 assert.deepEqual(await job(app),{status:'sent',attempts:1,lease_id:null,last_error_code:null});
}
try{
 await exec(...schema('schema.sql'),...schema('phase8-onboarding-foundation.sql'),...schema('phase8-invitation-recovery.sql'),...schema('shared-queue-fixture.sql'),
 ...Array.from({length:25},(_,i)=>`INSERT INTO ape_businesses(business_name,contact_email,status) VALUES('Synthetic ${i+1}','${email(i+1)}','${i===5?'pending':'approved'}')`));
 // Exercise direct-versus-queue contention in both request orders, with two named writers.
 for(const app of [1,2]){
  const attempts=app===1?[prepare(a,app,app),enqueue(b,app)]:[enqueue(a,app),prepare(b,app,app)];
  const results=await Promise.all(attempts),direct=results[app===1?0:1],queued=results[app===1?1:0];
  assert.equal(Number(Boolean(direct))+Number(queued),1);
  if(direct){
   assert.equal(await job(app),undefined);
   assert.equal(await enqueue(b,app),false);
   assert.equal(await begin(a,app,direct.claimId),true);
   assert.equal(await enqueue(b,app),false);
   assert.equal(await finish(a,app,direct.claimId),'accepted');
  }else{
   assert.equal(await prepare(a,app,100+app),null);
   const l=await lease(a,app);assert.ok(l);await finishRecovery(app,l.leaseId,100+app);
  }
  assert.equal(await claim(app),'accepted');
  assert.equal(await tokenCount(app),1);
  assert.equal(await enqueue(a,app),false);
  assert.equal(await lease(b,app),null);
 }
 // Deterministic queue-first and direct-first cases and duplicate queue admission/lease.
 assert.deepEqual((await Promise.all([enqueue(a,3),enqueue(b,3)])).sort(),[false,true]);
 assert.equal(await prepare(b,3,3),null);
 const leases=await Promise.all([lease(a,3),lease(b,3)]);
 assert.equal(leases.filter(Boolean).length,1);
 const l=leases.find(Boolean);
 assert.equal(await lease(b,3),null); // lost success acknowledgement cannot acquire again
 await finishRecovery(3,l.leaseId,3);
 const direct=(await prepare(a,4,4)).claimId;
 assert.equal(await enqueue(b,4),false);
 assert.equal(await begin(a,4,direct),true);
 assert.equal(await enqueue(b,4),false);
 assert.equal(await finish(a,4,direct),'accepted');
 // Input and eligibility checks; no gateway config or source credentials used.
 for(const enabled of [false,'true',1,null])assert.equal(await enqueue(a,5,{enabled}),false);
 for(const budget of [undefined,null,0,1,6,'0','6','01',' 2','2 ','2.0',''])assert.equal(await lease(a,5,{budget}),null);
 assert.equal(await enqueue(a,5,{email:'other@example.invalid'}),false);
 assert.equal(await enqueue(a,6),false); // pending application
 assert.equal(await enqueue(a,0),false);
 assert.equal(await job(5),undefined);
 assert.equal(await enqueue(a,5),true);
 for(const budget of [undefined,null,0,1,6,'0','6','01',' 2','2 ','2.0',''])assert.equal(await lease(b,5,{budget}),null);
 assert.equal(await lease(b,5,{enabled:'true'}),null);
 assert.equal((await job(5)).attempts,0);
 assert.equal(await lease(b,5,{budget:'1',email:'wrong@example.invalid'}),null);
 const valid=await lease(b,5,{budget:'1'});assert.ok(valid);
 await finishRecovery(5,valid.leaseId,5);
 // Admission rejects historical evidence, mismatched accounts and currently valid tokens.
 await exec("INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status) VALUES(7,'old-7','review_required'),(8,'old-8','provider_accepted')",
 "INSERT INTO ape_replacement_invitation_retry_ledger(application_id,claim_id,status) VALUES(8,'retry-8','provider_accepted')",
 "INSERT INTO ape_invitation_retry_history(application_id,attempts,status,last_error_code,original_updated_at,next_attempt_at) VALUES(9,1,'failed','old','2026-01-01',0)",
 `INSERT INTO ape_customer_accounts(application_id,email,status) VALUES(10,'wrong@example.invalid','invited'),(11,'${email(11)}','active'),(12,'${email(12)}','invited'),(13,'${email(13)}','invited')`,
 `INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT '${h(120)}',id,unixepoch()+600 FROM ape_customer_accounts WHERE application_id=12`,
 `INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT '${h(130)}',id,unixepoch()-1 FROM ape_customer_accounts WHERE application_id=13`);
 for(const app of [7,8,9,10,11,12]){
  assert.equal(await enqueue(b,app),false);
  assert.equal(await job(app),undefined);
 }
 assert.equal(await enqueue(a,13),true);
 assert.equal(await tokenCount(13),1); // lease/admission do not modify old tokens
 const l13=await lease(b,13);assert.ok(l13);await finishRecovery(13,l13.leaseId,13);
 assert.equal(await tokenCount(13),2);
 // Late historical evidence and recipient changes deny a lease without mutating the queued job.
 for(const app of [14,15,16,17,18,19,20,21,22,23])assert.equal(await enqueue(a,app),true);
 await exec("INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status) VALUES(14,'late-14','claimed')",
 "UPDATE ape_businesses SET contact_email='changed@example.invalid' WHERE id=15",
 "UPDATE ape_invitation_delivery_jobs SET attempts=1 WHERE application_id=16",
 "UPDATE ape_invitation_delivery_jobs SET next_attempt_at=unixepoch()+600 WHERE application_id=17",
 "UPDATE ape_invitation_delivery_jobs SET lease_id='unexpected' WHERE application_id=18",
 "UPDATE ape_invitation_delivery_jobs SET status='failed' WHERE application_id=19",
 "UPDATE ape_businesses SET status='pending' WHERE id=20",
 `INSERT INTO ape_customer_accounts(application_id,email) VALUES(21,'${email(21)}')`,
 `INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT '${h(210)}',id,unixepoch()+600 FROM ape_customer_accounts WHERE application_id=21`);
 for(const app of [14,15,16,17,18,19,20,21]){
  const before=await job(app);
  assert.equal(await lease(b,app,{budget:'5'}),null);
  assert.equal(await enqueue(b,app),false);
  assert.deepEqual(await job(app),before);
 }
 // Expired lease after a lost acknowledgement is not retried by the new candidate.
 const l22=await lease(a,22);assert.ok(l22);
 await exec("UPDATE ape_invitation_delivery_jobs SET lease_until=unixepoch()-1 WHERE application_id=22");
 assert.equal(await lease(b,22),null);assert.equal(await prepare(b,22,22,'recovery',l22.leaseId),null);
 assert.equal((await job(22)).attempts,1);
 // Late uncoordinated queue after DIRECT send authorization is review-only; never overwrite rogue queue.
 // The injected SQL models an old writer bypass; it is not a coordinated candidate path.
 const p25=(await prepare(a,25,25)).claimId;
 assert.equal(await begin(a,25,p25),true);
 await exec("INSERT INTO ape_invitation_delivery_jobs(application_id) VALUES(25)");
 assert.equal(await finish(b,25,p25),'review');
 assert.equal((await job(25)).status,'pending');
 assert.equal(await lease(b,25),null);assert.equal(await enqueue(b,25),false);
 assert.equal(await prepare(b,25,125),null);
 assert.equal(await tokenCount(25),1);
 // Missing schema cannot silently bypass the legacy fence.
 const before=await job(23);
 await exec("DROP TABLE ape_replacement_invitation_retry_ledger");
 await assert.rejects(lease(b,23));
 await assert.rejects(enqueue(b,24));
 assert.deepEqual(await job(23),before);
 assert.equal(await job(24),undefined);
 assert.equal(await claim(23),undefined);
 assert.equal(await tokenCount(23),0);
 console.log('Queue/claim coordination: exclusive admission, first-attempt leases, explicit budget, legacy/recipient fences, ambiguity and missing schema passed');
}finally{await dispose();}

async function miniflareFixture(){
 const {Miniflare}=await import('miniflare');
 const mf=new Miniflare({workers:['queue-a','queue-b'].map(name=>({
 name,modules:true,scriptPath:fileURLToPath(new URL('worker.mjs',import.meta.url)),compatibilityDate:'2025-01-01',
 d1Databases:{TEST_DB:'aa2bfa00-99e7-4418-aab1-1422713fb5dd'}
 }))});
 const [a,b]=await Promise.all([mf.getWorker('queue-a'),mf.getWorker('queue-b')]);
 const call=w=>async(op,extra={})=>{
  const r=await w.fetch('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,...extra})});
  if(!r.ok)throw Error('fixture '+r.status);
  return r.json();
 };
 return {a:call(a),b:call(b),dispose:()=>mf.dispose()};
}
async function sqliteFixture(){
 const {DatabaseSync}=await import('node:sqlite');
 const {prepareInvitation,beginTransport,finishTransport,quarantineExpired}=await import('./claim.mjs');
 const {enqueueCandidate,leaseCandidate}=await import('./queue.mjs');
 const dir=mkdtempSync(join(tmpdir(),'ape-queue-fixture-'));
 const handles=[0,1].map(()=>new DatabaseSync(join(dir,'fixture.sqlite')));
 handles[0].exec('PRAGMA journal_mode=WAL');
 handles.forEach(db=>db.exec('PRAGMA foreign_keys=ON'));
 const clean=rows=>JSON.parse(JSON.stringify(rows));
 const adapter=db=>({
  prepare(sql){
   const bind=(...args)=>{
    return {
     execute(){
      const st=db.prepare(sql);
      if(/\bRETURNING\b/i.test(sql)){
       const rows=clean(st.all(...args));
       return {results:rows,meta:{changes:db.prepare('SELECT changes() n').get().n}};
      }
      return {results:[],meta:{changes:st.run(...args).changes}};
     },
     async run(){return this.execute();},
     async first(){const row=db.prepare(sql).get(...args);return row?clean(row):null;}
    };
   };
   return {...bind(),bind};
  },
  async batch(stmts){
   db.exec('BEGIN IMMEDIATE');
   try{const out=stmts.map(s=>s.execute());db.exec('COMMIT');return out;}
   catch(e){db.exec('ROLLBACK');throw e;}
  }
 });
 const call=db=>async(op,{args,statements,sql}={})=>{
  const d=adapter(db);
  switch(op){
   case 'exec':return d.batch(statements.map(s=>d.prepare(s)));
   case 'query':return clean(db.prepare(sql).all());
   case 'enqueue':return enqueueCandidate(d,args);
   case 'lease':return leaseCandidate(d,args);
   case 'prepare':return prepareInvitation(d,args);
   case 'begin':return beginTransport(d,args);
   case 'finish':return finishTransport(d,args);
   case 'quarantine':return quarantineExpired(d);
   default:throw Error('unknown fixture operation');
  }
 };
 return {a:call(handles[0]),b:call(handles[1]),dispose:()=>{handles.forEach(db=>db.close());rmSync(dir,{recursive:true,force:true});}};
}
