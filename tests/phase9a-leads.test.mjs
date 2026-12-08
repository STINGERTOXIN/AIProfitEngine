import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {onRequestGet,onRequestPost} from '../functions/api/customer/leads.js';
import {hashToken} from '../lib/onboarding.mjs';

test('lead list checks actual SQL against two isolated businesses',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(`
 CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY,status TEXT);
 CREATE TABLE ape_customer_accounts(id INTEGER PRIMARY KEY,application_id INTEGER,status TEXT);
 CREATE TABLE ape_customer_sessions(token_hash TEXT PRIMARY KEY,account_id INTEGER,revoked_at TEXT,expires_at INTEGER);
 CREATE TABLE ape_leads(id INTEGER PRIMARY KEY,business_id INTEGER,customer_name TEXT,customer_email TEXT,inquiry TEXT,status TEXT,contact TEXT,notes TEXT,follow_up_date TEXT,created_at TEXT,updated_at TEXT,email_opt_in INTEGER,email_unsubscribed INTEGER);
 INSERT INTO ape_businesses VALUES(12,'approved'),(18,'approved');
 INSERT INTO ape_customer_accounts VALUES(1,18,'active'),(2,12,'active');
 INSERT INTO ape_leads VALUES(1,12,'Other business',NULL,'private','new','','',NULL,NULL,NULL,0,0);
 `);
 const a='a'.repeat(64),b='b'.repeat(64);
 const insert=sql.prepare('INSERT INTO ape_customer_sessions VALUES(?,?,NULL,unixepoch()+3600)');
 insert.run(await hashToken(a),1);insert.run(await hashToken(b),2);
 const DB={prepare(query){return {bind(...args){return {
 first:async()=>sql.prepare(query).get(...args),
 all:async()=>({results:sql.prepare(query).all(...args)})
 };}};}};
 const env={DB,CUSTOMER_LOGIN_ENABLED:'true',CUSTOMER_LEADS_ENABLED:'true'};
 const request=(token,query='',override={})=>onRequestGet({env:{...env,...override},request:new Request('https://example.test/api/customer/leads'+query,{headers:token?{Cookie:'__Host-ape_customer='+token}:{}})});
 assert.equal((await request(a,'',{CUSTOMER_LEADS_ENABLED:'false'})).status,503);
 assert.equal((await request(null)).status,401);
 assert.equal((await request('c'.repeat(64))).status,401);
 assert.deepEqual(await (await request(a)).json(),{leads:[],nextBefore:null});
 assert.equal((await (await request(b)).json()).leads[0].customer_name,'Other business');
 assert.equal((await request(a,'?business_id=12')).status,400);
 assert.equal((await request(a,'?before=0')).status,400);
 sql.exec("INSERT INTO ape_leads(id,business_id,customer_name) VALUES(2,18,'Own lead')");
 assert.deepEqual((await (await request(a)).json()).leads.map(x=>x.id),[2]);
 assert.deepEqual((await (await request(b)).json()).leads.map(x=>x.id),[1]);
 for(let i=3;i<=53;i++)sql.prepare('INSERT INTO ape_leads(id,business_id) VALUES(?,18)').run(i);
 const page=await (await request(a)).json();
 assert.equal(page.leads.length,50);assert.equal(page.nextBefore,4);
 assert.deepEqual((await (await request(a,'?before=4')).json()).leads.map(x=>x.id),[3,2]);
 sql.exec("UPDATE ape_customer_sessions SET revoked_at='now' WHERE account_id=1");
 assert.equal((await request(a)).status,401);
 sql.exec("UPDATE ape_businesses SET status='rejected' WHERE id=12");
 assert.equal((await request(b)).status,401);
 sql.exec("UPDATE ape_customer_sessions SET revoked_at=NULL WHERE account_id=1; UPDATE ape_businesses SET status='approved' WHERE id=12");
 const post=(token,body,origin='https://example.test',override={})=>onRequestPost({env:{...env,...override},request:new Request('https://example.test/api/customer/leads',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(token?{Cookie:'__Host-ape_customer='+token}:{})},body:JSON.stringify(body)})});
 const valid={customer_name:'New customer',inquiry:'Request a quote',customer_email:'test@example.test'};
 assert.equal((await post(a,valid,'https://example.test',{CUSTOMER_LEADS_ENABLED:'false'})).status,503);
 assert.equal((await post(null,valid)).status,401);
 assert.equal((await post(a,valid,'https://other.test')).status,403);
 assert.equal((await post(a,{...valid,business_id:12})).status,400);
 assert.equal((await post(a,{...valid,email_opt_in:1})).status,400);
 assert.equal((await post(a,{...valid,inquiry:''})).status,400);
 assert.equal((await post(a,{...valid,inquiry:'a'.repeat(17000)})).status,413);
 const created=await post(a,valid);assert.equal(created.status,201);
 const {id}=await created.json();
 const row=sql.prepare('SELECT * FROM ape_leads WHERE id=?').get(id);
 assert.equal(row.business_id,18);assert.equal(row.status,'new');assert.equal(row.email_opt_in,0);assert.equal(row.email_unsubscribed,0);
 assert.deepEqual((await (await request(b)).json()).leads.map(x=>x.id),[1]);
 sql.exec("UPDATE ape_customer_sessions SET revoked_at='now' WHERE account_id=1");
 assert.equal((await post(a,valid)).status,401);
 sql.close();
});
