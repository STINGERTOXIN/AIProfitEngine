// Opt-in offline browser check. Run with node --test tests/onboarding-browser-demo.mjs.
import {installGuide} from './onboarding-guide-demo.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {demoFixture} from './onboarding-demo-fixture.mjs';
import {onRequestPost as activate} from '../functions/api/activate.js';
import {onRequestPost as signIn} from '../functions/api/customer/login/request.js';
import {onRequestPost as confirm} from '../functions/api/customer/login/confirm.js';
import {onRequestGet as account} from '../functions/api/customer/account.js';
import * as leads from '../functions/api/customer/leads.js';
import * as drafts from '../functions/api/customer/drafts.js';
import {onRequestPost as logout} from '../functions/api/customer/logout.js';

const {chromium}=createRequire(import.meta.url)('playwright');
const files=new Map([
  ['/activate','activate.html'], ['/activation-client.js','activation-client.js'],
  ['/customer-sign-in','customer-sign-in.html'], ['/customer-sign-in-client.js','customer-sign-in-client.js'],
  ['/customer-portal','customer-portal.html'], ['/customer-portal-client.js','customer-portal-client.js']
]);
const handlers=new Map([
  ['POST /api/activate',activate],
  ['POST /api/customer/login/request',signIn],
  ['POST /api/customer/login/confirm',confirm],
  ['GET /api/customer/account',account],
  ['GET /api/customer/leads',leads.onRequestGet],
  ['POST /api/customer/leads',leads.onRequestPost],
  ['GET /api/customer/drafts',drafts.onRequestGet],
  ['POST /api/customer/drafts',drafts.onRequestPost],
  ['PATCH /api/customer/drafts',drafts.onRequestPatch],
  ['POST /api/customer/logout',logout]
]);

for (const width of [0,1280,390]) test(width?'Guided practice at '+width+'px':'Offline Chromium customer journey',async t=>{
  const browser=await chromium.launch({
    executablePath:existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined,
    args:['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking','--no-proxy-server']
  });
  t.after(()=>browser.close());
  const context=await browser.newContext({offline:true,serviceWorkers:'block'});
  const {env,origin,email,inbox,prompts,invites,invite}=demoFixture(t);
  const errors=[];
  // Allow only in-memory responses. No request may fall back to the network.
  await context.route('**/*',async route=>{
    try {
      const req=route.request();
      const url=new URL(req.url());
      assert.equal(url.origin,origin);
      const path=url.pathname;
      const file=files.get(path);
      if (file && req.method()==='GET') {
        const body=readFileSync(new URL('../'+file,import.meta.url));
        const contentType=file.endsWith('.js')?'text/javascript':'text/html; charset=utf-8';
        return await route.fulfill({body,contentType});
      }
      const handler=handlers.get(req.method()+' '+path);
      assert.ok(handler,'Unexpected request to '+path);
      const headers=await req.allHeaders();
      headers['cf-connecting-ip']='192.0.2.3';
      const request=new Request(url,{method:req.method(),headers,body:req.postDataBuffer()});
      const tasks=[];
      const result=await handler({env,request,waitUntil:p=>tasks.push(p)});
      await Promise.all(tasks);
      await route.fulfill({
        status:result.status,headers:Object.fromEntries(result.headers),body:await result.text()
      });
    } catch (err) {
      errors.push(err);
      await route.abort();
    }
  });
  if(width) await context.addInitScript(installGuide);
  const page=await context.newPage();
  if(width) await page.setViewportSize({width,height:850});
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>errors.push(error));
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const show=text=>page.getByText(text,{exact:true}).waitFor();
  const fill=(label,value)=>page.getByLabel(label,{exact:true}).fill(value);

  assert.equal(await invite(),'provider_accepted');
  await page.goto(origin+'/activate#token='+invites[0].token);
  assert.equal(page.url(),origin+'/activate');
  await click('Confirm activation');
  await page.getByText(/^Account activated/).waitFor();
  await page.goto(origin+'/customer-sign-in');
  await fill('Account email',email);
  await click('Send secure sign-in link');
  await page.getByText(/^If your account is eligible/).waitFor();
  assert.equal(inbox.length,1);
  const link=inbox[0].body.text.match(/https:\/\/[^\s]+\/customer-sign-in#token=[a-f0-9]{64}/)[0];
  assert.equal(new URL(link).origin,origin);
  await page.goto(link);
  await click('Confirm sign-in');
  await show('Demo Repairs');
  await show('No leads yet.');
  assert.equal(page.url(),origin+'/customer-portal');
  t.diagnostic('Activated and signed in using fictional links and real client scripts.');

  if(width){
    await show('Try your first follow-up');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.APE_DEMO_SCREENSHOT_DIR){
      await page.screenshot({path:join(process.env.APE_DEMO_SCREENSHOT_DIR,'guide-'+width+'.png')});
    }
    await fill('Name','Keep me');
    assert.equal(await page.getByText('Fill fictional example').isVisible(),false);
    await fill('Name','');
    await click('Fill fictional example');
    assert.equal(await page.getByLabel('Name',{exact:true}).inputValue(),'Demo Client');
    await show('No leads yet.');
  } else {
    await fill('Name','Demo Client');
    await fill('Inquiry','Synthetic private inquiry');
  }
  await click('Add lead');
  await show('Demo Client');
  await show('Showing 1 of 1 loaded leads.');
  await page.getByLabel(/^Non-identifying follow-up topic/).fill('Repair estimate');
  await page.getByRole('checkbox').check();
  await click('Generate AI draft');
  const draft='Would you like to schedule a repair estimate?';
  await show(draft);
  if(width) await show('Open View saved drafts to edit and review your message.');
  await click('View saved drafts');
  await show('Unreviewed');
  if(width) await show('Check the wording and facts. Save your edits before approving or rejecting the draft.');
  await fill('Subject','Repair estimate');
  await fill('Message',draft);
  await click('Save draft');
  await show('Saved — awaiting review');
  await click('Approve saved draft');
  await show('Approved');
  if(width) {
    await show('Practice complete. Your decision is saved. No message was sent.');
    await fill('Subject','Unsaved revision');
    await show('Your changes are unsaved. Save the draft and review it again.');
    assert.ok(await page.getByRole('button',{name:'Approve saved draft'}).isDisabled());
    await fill('Subject','Repair estimate');
  }
  await page.reload();
  await click('View saved drafts');
  await show('Approved');
  assert.equal(prompts.length,1);
  assert.equal(inbox.length,1);
  t.diagnostic('Added one lead, generated a simulated draft and verified approval persisted after reload.');

  await click('Sign out');
  await show('Signed out.');
  if(width) assert.equal(await page.locator('#guide').isVisible(),false);
  assert.equal((await context.cookies()).length,0);
  await page.reload();
  await show('Sign-in required.');
  assert.equal(await page.locator('#account').isVisible(),false);
  assert.deepEqual(errors,[]);
  t.diagnostic('Signed out, browser cookie cleared and dashboard locked.');
});
