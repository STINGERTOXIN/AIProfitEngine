// Offline journey. Handlers receive constructed Requests, never a server or live bindings.
import test from 'node:test';
import assert from 'node:assert/strict';
import {demoFixture} from './onboarding-demo-fixture.mjs';
import {onRequestPost as activate} from '../functions/api/activate.js';
import {onRequestPost as signIn} from '../functions/api/customer/login/request.js';
import {onRequestPost as confirm} from '../functions/api/customer/login/confirm.js';
import {onRequestGet as account} from '../functions/api/customer/account.js';
import * as leads from '../functions/api/customer/leads.js';
import {stage} from '../candidates/invitations/stage.mjs';
import {rmSync} from 'node:fs';
import {eraseReviewContent} from '../lib/review-erasure.mjs';
import * as currentDrafts from '../functions/api/customer/drafts.js';
import {onRequestPost as logout} from '../functions/api/customer/logout.js';

for(const split of [false,true]) test('Offline customer journey '+(split?'with split audit and erasure':'with existing schema'),async t=>{
  const root=split?stage():null;
  if(root)t.after(()=>rmSync(root,{recursive:true,force:true}));
  const drafts=split?await import(root+'/functions/api/customer/drafts.js'):currentDrafts;
  const {sql,env,origin,email,inbox,prompts,invites,invite}=demoFixture(t,split);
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
  if(split){
    const caseId='c'.repeat(32);
    sql.prepare('INSERT INTO review_erasure_grants VALUES(?,9001,?,unixepoch()+300,1,0,1)').run(caseId,lead);
    assert.equal(await eraseReviewContent(env.DB,{authorized:true,caseId,businessId:9001,leadId:lead}),'erased');
    const after=await (await invoke(drafts.onRequestGet,'customer/drafts?lead='+lead,200)).json();
    assert.deepEqual(after.drafts,[]);
    assert.equal(sql.prepare('SELECT count(*) n FROM review_events').get().n,2);
    assert.equal(sql.prepare('SELECT count(*) n FROM review_payloads').get().n,0);
    await invoke(drafts.onRequestPatch,'customer/drafts',404,{id,lead,action:'save',revision:2,subject:'Late',body:'Blocked'},'PATCH');
  }
  t.diagnostic('Other tenant excluded. Synthetic draft saved and approved without sending.');

  await invoke(logout,'customer/logout',200,{});
  // Deliberately reuse the old cookie to prove server-side revocation.
  await invoke(account,'customer/account',401);
  await invoke(leads.onRequestGet,'customer/leads',401);
  t.diagnostic('Logout revoked the session. Old cookie rejected.');
});
