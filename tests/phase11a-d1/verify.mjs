import {Miniflare} from 'miniflare';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// Separate named local worker configurations, same disposable D1 identifier.
const mf=new Miniflare({workers:['direct','recovery'].map(name=>({
 name,modules:true,scriptPath:'worker.mjs',compatibilityDate:'2025-01-01',
 d1Databases:{TEST_DB:'a8c86de0-4eb2-4f2e-8540-cc75286b098d'}
}))});
const h=c=>c.repeat(64);
const schema=name=>readFileSync(name,'utf8').split('\n').filter(line=>!line.trimStart().startsWith('--')).join('\n').split(';').map(s=>s.trim()).filter(Boolean);
try{
 const direct=await mf.getWorker('direct'),recovery=await mf.getWorker('recovery');
 async function call(worker,op,args={}){
   const r=await worker.fetch('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,...args})});
   if(!r.ok)throw Error('fixture response '+r.status);
   return r.json();
 }
 const attempt=(worker,app,nonce,hash,email='app'+app+'@example.invalid',now=0)=>call(worker,'attempt',{app,nonce,hash,email,now});
 const snap=worker=>call(worker,'snapshot');
 await call(direct,'init',{statements:[
   'CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,contact_email TEXT NOT NULL,status TEXT NOT NULL)',
   ...schema('phase8-onboarding-foundation.sql'),
   ...schema('phase8-invitation-recovery.sql'),
   'CREATE TABLE legacy(app INTEGER PRIMARY KEY)',
   "CREATE TABLE proposed_claim(app INTEGER PRIMARY KEY REFERENCES ape_businesses(id),nonce TEXT UNIQUE NOT NULL,state TEXT NOT NULL CHECK(state IN ('preparing','intent','review')),expires INTEGER NOT NULL)",
   ...Array.from({length:7},(_,i)=>`INSERT INTO ape_businesses VALUES(${i+1},'app${i+1}@example.invalid','${i===6?'pending':'approved'}')`),
   "INSERT INTO ape_customer_accounts(application_id,email) VALUES(1,'app1@example.invalid'),(2,'app2@example.invalid')",
   `INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) VALUES('${h('a')}',1,999),('${h('b')}',2,999)`,
   'INSERT INTO legacy VALUES(6)'
 ]});
 const initial=await snap(direct);
 // Binding parity: recovery sees initial state written via direct.
 assert.deepEqual(await snap(recovery),initial);
 const wins=await Promise.all([attempt(direct,1,'direct-1',h('c')),attempt(recovery,1,'recovery-1',h('d'))]);
 assert.equal(wins.filter(Boolean).length,1);
 const winner=wins[0]?'direct-1':'recovery-1';
 const after=await snap(recovery);
 assert.equal(after.claims[0].nonce,winner);
 assert.equal(after.tokens.filter(r=>r.account_id===1&&r.revoked_at===null).length,1);
 assert.equal(await attempt(direct,1,winner,h('e')),false);
 assert.deepEqual(await snap(direct),after);
 // Failed token insert must roll back both claim and previous token revocation.
 await assert.rejects(attempt(recovery,2,'rollback',h('a')));
 assert.deepEqual(await snap(direct),after);
 assert.equal(await attempt(direct,2,'retry',h('e')),true);
 assert.deepEqual(await Promise.all([attempt(recovery,3,'independent-a',h('f')),attempt(direct,4,'independent-b',h('0'))]),[true,true]);
 const beforeReject=await snap(direct);
 assert.equal(await attempt(recovery,5,'wrong-email',h('1'),'wrong@example.invalid'),false);
 assert.equal(await attempt(direct,6,'legacy',h('2')),false);
 assert.equal(await attempt(recovery,7,'pending',h('3')),false);
 assert.deepEqual(await snap(recovery),beforeReject);
 assert.equal(await call(direct,'recover',{now:9}),0);
 assert.equal(await call(recovery,'recover',{now:10}),4);
 assert.equal(await call(direct,'recover',{now:20}),0);
 assert.equal(await attempt(recovery,1,'late',h('4'),undefined,20),false);
 const quarantined=await snap(direct);
 assert.equal(quarantined.claims.every(c=>c.state==='review'),true);
 assert.deepEqual(quarantined.tokens,beforeReject.tokens);
 await call(direct,'drop-legacy');
 await assert.rejects(attempt(recovery,5,'missing',h('5')));
 assert.deepEqual(await snap(recovery),quarantined);
 console.log('Two named local workers shared schema; atomic ownership and recovery gates passed');
}finally{await mf.dispose();}
