import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequestPost} from '../functions/api/customer/login/request.js';

const origin='https://aiprofitengine.ai';
const email='pilot@example.invalid';
const ip='192.0.2.42';
const request=(recipient=email)=>new Request(origin+'/api/customer/login/request',{
 method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':ip},body:JSON.stringify({email:recipient})
});
function fixture(){
 const db=new DatabaseSync(':memory:');
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT NOT NULL);");
 for(const name of ['phase8-onboarding-foundation.sql','phase8-customer-sessions.sql','phase8-login-rate-limits.sql']){
  db.exec(readFileSync(new URL('../docs/'+name,import.meta.url),'utf8'));
 }
 db.exec("INSERT INTO ape_businesses(id,status) VALUES(9001,'approved'),(9002,'approved');");
 db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(1,9001,?,'active')").run(email);
 // Execute the actual handler SQL and approximate D1's response shape using real SQLite.
 const adapter={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {
  first:async()=>stmt.get(...args)??null,
  all:async()=>({results:stmt.all(...args)}),
  run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})
 };}};}};
 return {db,env:{DB:adapter,CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),RESEND_API_KEY:'synthetic-only',RESEND_FROM_EMAIL:'sender@example.invalid',CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'true'}};
}
for(const [name,recipient,setup,expected] of [
 ['eligible',email,()=>{},1],
 ['case insensitive',email.toUpperCase(),()=>{},1],
 ['unknown','unknown@example.invalid',()=>{},0],
 ['disabled',email,db=>db.exec("UPDATE ape_customer_accounts SET status='disabled'"),0],
 ['unapproved',email,db=>db.exec("UPDATE ape_businesses SET status='pending' WHERE id=9001"),0],
 ['ambiguous',email,db=>db.prepare("INSERT INTO ape_customer_accounts(id,application_id,email,status) VALUES(2,9002,?,'active')").run(email),0],
]){
 test('SQLite login pipeline: '+name,async t=>{
  const {db,env}=fixture();
  t.after(()=>db.close());setup(db);
  const tasks=[],events=[];let deliveries=0;
  t.mock.method(console,'info',(...args)=>events.push(args.join(' ')));
  t.mock.method(console,'error',(...args)=>events.push(args.join(' ')));
  t.mock.method(globalThis,'fetch',async (url,options)=>{
   assert.equal(url,'https://api.resend.com/emails');
   const body=JSON.parse(options.body);
   assert.deepEqual(body.to,[email]);
   assert.match(body.text,/\/customer-sign-in#token=[a-f0-9]{64}/);
   deliveries++;return new Response(null,{status:200});
  });
  const response=await onRequestPost({request:request(recipient),env,waitUntil:p=>tasks.push(p)});
  assert.equal(response.status,202);
  assert.deepEqual(await response.json(),{ok:true});
  assert.equal(tasks.length,1);
  await Promise.all(tasks);
  const rates=db.prepare('SELECT COUNT(*) AS n,MAX(attempts) AS max FROM ape_login_rate_limits').get();
  assert.equal(rates.n,3);assert.equal(rates.max,1);
  const challenges=db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').get();
  assert.equal(challenges.n,expected);assert.equal(deliveries,expected);
  assert.ok(events.some(x=>x.endsWith(expected?'provider_accepted':'account_not_unique_or_ineligible')));
  assert.ok(!events.join(' ').includes(email));
 });
}
test('SQLite login pipeline: fourth email attempt stays generic and does not issue another challenge',async t=>{
 const {db,env}=fixture();t.after(()=>db.close());let deliveries=0;
 t.mock.method(console,'info',()=>{});t.mock.method(console,'error',()=>{});
 t.mock.method(globalThis,'fetch',async()=>{deliveries++;return new Response(null,{status:200});});
 for(let i=0;i<4;i++){
  const tasks=[];
  const response=await onRequestPost({request:request(),env,waitUntil:p=>tasks.push(p)});
  assert.equal(response.status,202);assert.deepEqual(await response.json(),{ok:true});
  assert.equal(tasks.length,i===3?0:1);
  await Promise.all(tasks);
 }
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ape_customer_login_challenges').get().n,3);
 assert.equal(deliveries,3);
});
