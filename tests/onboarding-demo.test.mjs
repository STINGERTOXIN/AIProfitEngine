// Offline journey. Handlers receive constructed Requests, never a server or live bindings.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {dispatchInvitation} from '../lib/shared-invitation-dispatch.mjs';
import {onRequestPost as activate} from '../functions/api/activate.js';
import {onRequestPost as signIn} from '../functions/api/customer/login/request.js';
import {onRequestPost as confirm} from '../functions/api/customer/login/confirm.js';
import {onRequestGet as account} from '../functions/api/customer/account.js';
import * as leads from '../functions/api/customer/leads.js';
import * as drafts from '../functions/api/customer/drafts.js';
import {onRequestPost as logout} from '../functions/api/customer/logout.js';

function localDatabase(sql) {
  for (const file of [
    'tests/phase11c-d1/schema.sql',
    'docs/phase8-onboarding-foundation.sql', 'docs/phase8-invitation-recovery.sql',
    'docs/phase8-customer-sessions.sql', 'docs/phase8-login-rate-limits.sql'
  ]) sql.exec(readFileSync(new URL('../'+file, import.meta.url), 'utf8'));
  sql.exec(`
    INSERT INTO ape_businesses(id,business_name,contact_email,status)
    VALUES(9001,'Demo Repairs','owner@example.invalid','approved'),
          (9002,'Other Business','other@example.invalid','approved');
    CREATE TABLE ape_leads(id INTEGER PRIMARY KEY,business_id INTEGER REFERENCES ape_businesses(id),
      customer_name TEXT,customer_email TEXT,inquiry TEXT,status TEXT,contact TEXT,notes TEXT,
      follow_up_date TEXT,created_at TEXT,updated_at TEXT,email_opt_in INTEGER,email_unsubscribed INTEGER);
    INSERT INTO ape_leads(id,business_id,customer_name,status) VALUES(1,9002,'Other lead','new');
  `);
  for (const file of ['phase9b-drafts','phase9c-draft-reviews']) {
    sql.exec(readFileSync(new URL('../migrations/'+file+'.sql', import.meta.url), 'utf8'));
  }

  // Execute handler SQL, including RETURNING rows and changes() in the same transaction.
  return {
    prepare(query) {
      const stmt=sql.prepare(query);
      return {bind(...args) {
        return {
          first:()=>stmt.get(...args) ?? null,
          all:()=>({results:stmt.all(...args)}),
          run:()=>({meta:stmt.run(...args)}),
          execute() {
            const results=stmt.all(...args);
            return {results,meta:sql.prepare('SELECT changes() AS changes').get()};
          }
        };
      }};
    },
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const result=statements.map(s=>s.execute());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

test('Offline customer journey from invitation to approved draft and logout',async t=>{
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  const DB=localDatabase(sql);
  const email='owner@example.invalid';
  // The login handler requires an exact allowed origin even for in-process requests.
  const origin='https://phase9c-draft-review-2026121.aiprofitengine.pages.dev';
  const inbox=[], prompts=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    inbox.push({url,body:JSON.parse(options.body)});
    return new Response(null,{status:200});
  });
  const env={
    DB, ONBOARDING_ENABLED:'true', ONBOARDING_ORIGIN:origin, CUSTOMER_PREVIEW_LOGIN_ENABLED:'true',
    CUSTOMER_LOGIN_ENABLED:'true', CUSTOMER_LEADS_ENABLED:'true', CUSTOMER_DRAFTS_ENABLED:'true',
    CUSTOMER_DRAFTS_PILOT_BUSINESS_ID:'9001', CUSTOMER_DRAFT_REVIEW_ENABLED:'true',
    LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64), RESEND_API_KEY:'synthetic-only',
    RESEND_FROM_EMAIL:'demo@example.invalid',
    AI:{async run(model,input) {
      prompts.push(input);
      return {choices:[{message:{content:'Would you like to schedule a repair estimate?'}}]};
    }}
  };
  let cookie='';
  async function invoke(handler,path,status,body,method=body?'POST':'GET') {
    const tasks=[];
    const request=new Request(origin+'/api/'+path,{
      method,body:JSON.stringify(body),headers:{
        'Content-Type':'application/json',Origin:origin,Cookie:cookie,'CF-Connecting-IP':'192.0.2.3'
      }
    });
    const response=await handler({env,request,waitUntil:task=>tasks.push(task)});
    await Promise.all(tasks);
    assert.equal(response.status,status,method+' '+path);
    return response;
  }

  const invites=[];
  const invite=()=>dispatchInvitation({
    DB, SHARED_INVITATIONS_ENABLED:'true',ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',
    ONBOARDING_ORIGIN:'https://aiprofitengine.ai',ONBOARDING_ALLOWED_APPLICATION_ID:'9001',
    REPLACEMENT_INVITATION_ENABLED:'false',REPLACEMENT_RETRY_ENABLED:'false'
  },{app:9001,action:'direct',requestOrigin:'https://aiprofitengine.ai'},{
    authorize:async recipient=>recipient.email===email,
    transport:async message=>{invites.push(message);return {sent:true};}
  });
  assert.equal(await invite(),'provider_accepted');
  assert.equal(await invite(),'claim_blocked');
  assert.equal(invites.length,1);
  assert.equal(invites[0].email,email);
  await invoke(activate,'activate',200,{token:invites[0].token});
  await invoke(activate,'activate',400,{token:invites[0].token});
  t.diagnostic('One synthetic invitation, activation completed, replay rejected.');

  await invoke(account,'customer/account',401);
  await invoke(signIn,'customer/login/request',202,{email});
  assert.equal(inbox.length,1);
  assert.equal(inbox[0].url,'https://api.resend.com/emails');
  assert.deepEqual(inbox[0].body.to,[email]);
  const token=inbox[0].body.text.match(/customer-sign-in#token=([a-f0-9]{64})/)[1];
  const session=await invoke(confirm,'customer/login/confirm',200,{token});
  const header=session.headers.get('Set-Cookie');
  assert.ok(header.includes('Secure; HttpOnly; SameSite=Strict'));
  cookie=header.split(';')[0];
  await invoke(confirm,'customer/login/confirm',400,{token});
  const profile=await (await invoke(account,'customer/account',200)).json();
  assert.equal(profile.account.businessName,'Demo Repairs');
  t.diagnostic('Single-use login established a protected Demo Repairs session.');

  const {id:lead}=await (await invoke(leads.onRequestPost,'customer/leads',201,{
    customer_name:'Demo Client',customer_email:'client@example.invalid',inquiry:'Private fixture inquiry'
  })).json();
  const list=await (await invoke(leads.onRequestGet,'customer/leads',200)).json();
  assert.deepEqual(list.leads.map(row=>row.id),[lead]);
  await invoke(drafts.onRequestGet,'customer/drafts?lead=1',404);
  const {id,draft}=await (await invoke(drafts.onRequestPost,'customer/drafts',201,{
    id:lead,topic:'Repair estimate',confirmed:true
  })).json();
  assert.doesNotMatch(JSON.stringify(prompts),/Demo Client|example.invalid|Private fixture inquiry/);
  await invoke(drafts.onRequestPatch,'customer/drafts',200,{
    id,lead,action:'save',revision:0,subject:'Repair estimate',body:draft
  },'PATCH');
  await invoke(drafts.onRequestPatch,'customer/drafts',200,{id,lead,action:'approve',revision:1},'PATCH');
  const review=await (await invoke(drafts.onRequestGet,'customer/drafts?lead='+lead,200)).json();
  assert.deepEqual(review.drafts[0].history.map(event=>event.action),['approve','save']);
  assert.equal(prompts.length,1);
  assert.equal(inbox.length,1);
  t.diagnostic('Other tenant excluded. Synthetic draft saved and approved without sending.');

  await invoke(logout,'customer/logout',200,{});
  // Deliberately reuse the old cookie to prove server-side revocation.
  await invoke(account,'customer/account',401);
  await invoke(leads.onRequestGet,'customer/leads',401);
  t.diagnostic('Logout revoked the session. Old cookie rejected.');
});
