import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequestPost as requestLogin} from '../functions/api/customer/login/request.js';
import {onRequestPost as confirmLogin} from '../functions/api/customer/login/confirm.js';
import {onRequestGet as account} from '../functions/api/customer/account.js';
import {onRequestPost as logout} from '../functions/api/customer/logout.js';
import {hashToken} from '../lib/onboarding.mjs';

const origin='https://aiprofitengine.ai', email='pilot@example.invalid';
const cookieName='__Host-ape_customer';
const post=(path,body,headers={})=>new Request(origin+path,{
 method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.42',...headers},
 body:JSON.stringify(body)
});
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL,business_name TEXT,plan TEXT);");
 for(const file of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql'])
  db.exec(readFileSync(new URL('../docs/'+file,import.meta.url),'utf8'));
 db.exec("INSERT INTO ape_businesses VALUES(9001,'approved','Synthetic pilot','starter'),(9002,'approved','Other tenant','other');");
 db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,?,'active'),(2,9002,'other@example.invalid','active')").run(email);
 // Adapt real SQLite to D1's result shape and transactional batch; no external services.
 const adapter={prepare(sql){const stmt=db.prepare(sql);return{bind(...args){
  const execute=()=>({meta:{changes:Number(stmt.run(...args).changes)}});
  return {first:async()=>stmt.get(...args)??null,all:async()=>({results:stmt.all(...args)}),run:async()=>execute(),execute};
 }}} ,async batch(stmts){db.exec('BEGIN');try{const results=stmts.map(s=>s.execute());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const env={DB:adapter,CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),
  RESEND_API_KEY:'synthetic-only',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'false',CUSTOMER_STAGE_TRACE_ENABLED:'false'};
 const deliveries=[],unexpected=[];
 t.mock.method(console,'info',()=>{});t.mock.method(console,'error',()=>{});
 // Never forward any fetch. A rejected unexpected attempt fails the test even if the handler catches it.
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url!=='https://api.resend.com/emails'||options?.method!=='POST'){unexpected.push('unexpected outbound');return new Response(null,{status:403});}
  deliveries.push(JSON.parse(options.body));return new Response(null,{status:200});
 });
 t.after(()=>assert.deepEqual(unexpected,[]));
 const requestLink=async(recipient=email)=>{
  const pending=[];
  const response=await requestLogin({request:post('/api/customer/login/request',{email:recipient}),env,waitUntil:p=>pending.push(p)});
  assert.equal(response.status,202);assert.deepEqual(await response.json(),{ok:true});
  await Promise.all(pending);
  return response;
 };
 const tokenFromMail=async()=>{
  await requestLink();
  assert.equal(deliveries.length,1);assert.deepEqual(deliveries[0].to,[email]);
  const token=deliveries[0].text.match(/https:\/\/aiprofitengine\.ai\/customer-sign-in#token=([a-f0-9]{64})/)?.[1];
  assert.ok(token,'expected a synthetic link in the intercepted delivery');
  return token;
 };
 const confirm=(token,headers={})=>confirmLogin({request:post('/api/customer/login/confirm',{token},headers),env});
 const getAccount=(cookie='')=>account({request:new Request(origin+'/api/customer/account',{headers:{Cookie:cookie}}),env});
 const signOut=(cookie,headers={})=>logout({request:post('/api/customer/logout',{}, {Cookie:cookie,...headers}),env});
 return {db,env,deliveries,requestLink,tokenFromMail,confirm,getAccount,signOut};
}
test('public sign-in lifecycle: mocked link, atomic confirmation, scoped account and revoked logout',async t=>{
 const f=fixture(t);
 assert.equal((await f.getAccount()).status,401);
 const token=await f.tokenFromMail(), challenge=f.db.prepare('SELECT * FROM ape_customer_login_challenges').get();
 assert.equal(challenge.token_hash,await hashToken(token));assert.notEqual(challenge.token_hash,token);assert.equal(challenge.account_id,1);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_customer_sessions').get().n,0);
 // Simultaneous replay is rejected; only the winner receives a session cookie.
 const responses=await Promise.all([f.confirm(token),f.confirm(token)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,400]);
 const success=responses.find(r=>r.status===200),failure=responses.find(r=>r.status===400);
 assert.equal(failure.headers.get('Set-Cookie'),null);
 assert.deepEqual(await success.json(),{ok:true});
 assert.equal(success.headers.get('Cache-Control'),'no-store');
 const setCookie=success.headers.get('Set-Cookie');
 assert.match(setCookie,/^__Host-ape_customer=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800$/);
 const cookie=setCookie.split(';')[0], sessionToken=cookie.slice(cookieName.length+1);
 const session=f.db.prepare('SELECT * FROM ape_customer_sessions').get();
 assert.equal(session.token_hash,await hashToken(sessionToken));assert.notEqual(sessionToken,token);
 assert.equal(session.account_id,1);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_customer_sessions').get().n,1);
 assert.ok(f.db.prepare('SELECT consumed_at FROM ape_customer_login_challenges').get().consumed_at);
 const privateResponse=await f.getAccount(cookie);
 assert.equal(privateResponse.status,200);assert.equal(privateResponse.headers.get('Cache-Control'),'private, no-store');
 assert.deepEqual(await privateResponse.json(),{account:{email,status:'active',activatedAt:null,businessName:'Synthetic pilot',plan:'starter'}});
 assert.equal((await f.getAccount(cookie+'; '+cookie)).status,401);
 assert.equal((await f.signOut(cookie,{Origin:'https://example.invalid'})).status,403);
 assert.equal((await f.getAccount(cookie)).status,200);
 const ended=await f.signOut(cookie);assert.equal(ended.status,200);
 assert.match(ended.headers.get('Set-Cookie'),/^__Host-ape_customer=; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=0$/);
 assert.ok(f.db.prepare('SELECT revoked_at FROM ape_customer_sessions').get().revoked_at);
 assert.equal((await f.getAccount(cookie)).status,401);
 assert.equal((await f.confirm(token)).status,400);
});
for(const [name,sql] of [
 ['expired challenge','UPDATE ape_customer_login_challenges SET expires_at=0'],
 ['revoked challenge','UPDATE ape_customer_login_challenges SET revoked_at=CURRENT_TIMESTAMP'],
 ['disabled account',"UPDATE ape_customer_accounts SET status='disabled' WHERE id=1"],
 ['unapproved business',"UPDATE ape_businesses SET status='pending' WHERE id=9001"]
])test('confirmation fails closed: '+name,async t=>{
 const f=fixture(t),token=await f.tokenFromMail();f.db.exec(sql);
 const r=await f.confirm(token);assert.equal(r.status,400);assert.equal(r.headers.get('Set-Cookie'),null);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_customer_sessions').get().n,0);
});
test('cross-origin confirmation cannot consume a valid link',async t=>{
 const f=fixture(t),token=await f.tokenFromMail();
 assert.equal((await f.confirm(token,{Origin:'https://example.invalid'})).status,403);
 assert.equal(f.db.prepare('SELECT consumed_at FROM ape_customer_login_challenges').get().consumed_at,null);
 assert.equal((await f.confirm(token)).status,200);
});
test('unknown recipient remains generic and cannot create a link or session',async t=>{
 const f=fixture(t);await f.requestLink('unknown@example.invalid');
 assert.equal(f.deliveries.length,0);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_customer_login_challenges').get().n,0);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM ape_customer_sessions').get().n,0);
 assert.equal((await f.confirm('f'.repeat(64))).status,400);
});
test('existing session loses access when the account is disabled',async t=>{
 const f=fixture(t),token=await f.tokenFromMail();
 const r=await f.confirm(token);assert.equal(r.status,200);
 const cookie=r.headers.get('Set-Cookie').split(';')[0];
 assert.equal((await f.getAccount(cookie)).status,200);
 f.db.exec("UPDATE ape_customer_accounts SET status='disabled' WHERE id=1");
 assert.equal((await f.getAccount(cookie)).status,401);
});
