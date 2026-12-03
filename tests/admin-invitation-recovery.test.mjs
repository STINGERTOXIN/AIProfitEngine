import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {onRequestPost} from '../functions/api/admin/subscribers.js';

test('admin recovery authorization, gates and atomic eligibility', async (t) => {
 const db = new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(`CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT);
 CREATE TABLE ape_customer_accounts(id INTEGER PRIMARY KEY,application_id INTEGER,status TEXT);
 CREATE TABLE ape_activation_tokens(account_id INTEGER,expires_at INTEGER,consumed_at TEXT,revoked_at TEXT);
 CREATE TABLE ape_invitation_delivery_jobs(application_id INTEGER PRIMARY KEY);
 INSERT INTO ape_businesses VALUES(18,'approved'),(19,'approved');
 INSERT INTO ape_customer_accounts VALUES(1,18,'invited'),(2,19,'invited');
 INSERT INTO ape_activation_tokens VALUES(1,unixepoch()-10,NULL,NULL);`);
 const domain='test.cloudflareaccess.com', origin='https://aiprofitengine.ai';
 const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
 const jwk={...await crypto.subtle.exportKey('jwk',keys.publicKey),kid:'test',alg:'RS256',use:'sig'};
 const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 async function jwt(email){
  const payload=enc({alg:'RS256',kid:'test'})+'.'+enc({iss:'https://'+domain,aud:['test-aud'],email,exp:Math.floor(Date.now()/1000)+600});
  return payload+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode(payload))).toString('base64url');
 }
 const admin=await jwt('admin@example.invalid'), other=await jwt('other@example.invalid');
 t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url,'https://'+domain+'/cdn-cgi/access/certs');
  return Response.json({keys:[jwk]});
 });
 let accesses=0;
 const env={ADMIN_SUBSCRIBERS_ENABLED:'true',ACCESS_TEAM_DOMAIN:domain,ACCESS_AUD:'test-aud',ADMIN_EMAIL:'admin@example.invalid',ADMIN_INVITATION_RECOVERY_ENABLED:'true',ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',INVITATION_RECOVERY_ENABLED:'true',ONBOARDING_ALLOWED_APPLICATION_ID:'18',ONBOARDING_ORIGIN:origin,DB:{prepare(sql){accesses++;return {bind(...args){return {run:async()=>({meta:db.prepare(sql).run(...args)})};}};}}};
 const call=(id=18,token=admin,overrides={},requestOrigin=origin,urlOrigin=origin)=>onRequestPost({env:{...env,...overrides},request:new Request(urlOrigin+'/api/admin/subscribers',{method:'POST',headers:{'Content-Type':'application/json',Origin:requestOrigin,...(token?{'Cf-Access-Jwt-Assertion':token}:{})},body:JSON.stringify({action:'recover_invitation',id})})});
 const count=()=>db.prepare('SELECT COUNT(*) n FROM ape_invitation_delivery_jobs').get().n;
 assert.equal((await call(18,null)).status,403);
 assert.equal((await call(18,other)).status,403);
 assert.equal((await call(18,admin.slice(0,-5)+'AAAAA')).status,403);
 for(const flag of ['ADMIN_INVITATION_RECOVERY_ENABLED','ONBOARDING_ENABLED','AUTO_INVITATIONS_ENABLED','INVITATION_RECOVERY_ENABLED']) assert.equal((await call(18,admin,{[flag]:'false'})).status,403);
 assert.equal((await call(19)).status,403);
 assert.equal((await call('18')).status,400);
 assert.equal((await call(18,admin,{},'https://preview.example.invalid','https://preview.example.invalid')).status,403);
 assert.equal(accesses,0);
 db.exec("UPDATE ape_businesses SET status='pending' WHERE id=18");
 assert.equal((await call()).status,409);
 db.exec("UPDATE ape_businesses SET status='approved' WHERE id=18; UPDATE ape_customer_accounts SET status='active' WHERE id=1");
 assert.equal((await call()).status,409);
 db.exec("UPDATE ape_customer_accounts SET status='invited' WHERE id=1; UPDATE ape_activation_tokens SET expires_at=unixepoch()+600");
 assert.equal((await call()).status,409);
 assert.equal(count(),0);
 db.exec("UPDATE ape_activation_tokens SET expires_at=unixepoch()-10");
 const responses=await Promise.all([call(),call()]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[202,409]);
 assert.equal(count(),1);
 assert.equal((await call()).status,409);
 assert.equal(db.prepare('SELECT application_id FROM ape_invitation_delivery_jobs').get().application_id,18);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM ape_activation_tokens').get().n,1);
});
