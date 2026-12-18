import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readFileSync,rmSync} from 'node:fs';
import {stage} from '../candidates/invitations/stage.mjs';
const {Miniflare}=createRequire(import.meta.url)('miniflare');

test('Staged Pages and cron share one disposable D1 with synthetic Access and provider',async t=>{
  const root=stage();
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const {onRequestPost}=await import(root+'/functions/api/admin/subscribers.js');
  const {default:scheduled}=await import(root+'/scheduled.mjs');
  const {default:standalone}=await import(root+'/standalone.mjs');
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',d1Databases:['DB'],compatibilityDate:'2025-01-01'});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  for(const f of ['tests/phase11c-d1/schema.sql','docs/phase8-onboarding-foundation.sql',
      'docs/phase8-invitation-recovery.sql','docs/shared-queue-fixture.sql','migrations/phase7_review_audit_events.sql']){
    const ddl=readFileSync(new URL('../'+f,import.meta.url),'utf8').replace(/^--.*$/gm,'');
    for(const sql of ddl.split(';').filter(s=>s.trim())) await db.prepare(sql).run();
  }
  const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const key={...publicKey.export({format:'jwk'}),kid:'fixture',use:'sig',alg:'RS256'};
  const origin='https://aiprofitengine.ai';
  const issuer='https://example.cloudflareaccess.com';
  const admin='reviewer@example.invalid';
  const encode=obj=>Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned=encode({alg:'RS256',kid:key.kid})+'.'+encode({iss:issuer,aud:'test',email:admin,exp:Math.floor(Date.now()/1000)+300});
  const jwt=unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),privateKey).toString('base64url');
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url===issuer+'/cdn-cgi/access/certs')return Response.json({keys:[key]});
    const {to}=JSON.parse(options.body);
    calls.push([url,options.redirect,to[0]]);
    if(to[0]==='demo4@example.invalid')throw new Error('uncertain acceptance');
    return Response.json({id:'synthetic'});
  });
  const email=id=>'demo'+id+'@example.invalid';
  const env=id=>({
    DB:db, ADMIN_SUBSCRIBERS_ENABLED:'true',ACCESS_TEAM_DOMAIN:issuer,ACCESS_AUD:'test',ADMIN_EMAIL:admin,
    ADMIN_REVIEW_AUDIT_ENABLED:'true',ADMIN_INVITATION_RECOVERY_ENABLED:'true',
    ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',ONBOARDING_ORIGIN:origin,
    SHARED_INVITATIONS_ENABLED:'true',SHARED_INVITATION_RECIPIENT:email(id),
    ONBOARDING_ALLOWED_APPLICATION_ID:String(id),INVITATION_RECOVERY_ENABLED:'true',
    REPLACEMENT_INVITATION_ENABLED:'false',REPLACEMENT_RETRY_ENABLED:'false',
    INVITATION_MAX_ATTEMPTS:'1',SHARED_INVITATION_CRON:'0 * * * *',SHARED_INVITATION_SCHEDULER:'scheduled',
    RESEND_API_KEY:'synthetic-only',RESEND_FROM_EMAIL:'demo@example.invalid'
  });
  const post=(id,config={},data={status:'approved'},token=jwt)=>onRequestPost({
    env:{...env(id),...config},request:new Request(origin+'/api/admin/subscribers',{method:'POST',
      headers:{Origin:origin,'Content-Type':'application/json','Cf-Access-Jwt-Assertion':token},
      body:JSON.stringify({id,...data})})});
  const run=(worker,id,config={})=>{
    let task;
    worker.scheduled({cron:'0 * * * *'},{...env(id),...config},{waitUntil:p=>{task=p;}});
    return task;
  };
  const row=sql=>db.prepare(sql).first();
  for(let i=1;i<=6;i++) await db.prepare("INSERT INTO ape_businesses(business_name,contact_email) VALUES('Demo',?)").bind(email(i)).run();
  assert.equal((await post(1,{SHARED_INVITATIONS_ENABLED:undefined})).status,503);
  assert.equal((await post(1,{},undefined,'invalid')).status,403);
  assert.equal((await post(1,{INVITATION_MAX_ATTEMPTS:'01'})).status,403);
  assert.equal((await post(1,{REPLACEMENT_RETRY_ENABLED:'true'})).status,403);
  assert.equal((await row('SELECT count(*) n FROM ape_application_review_events')).n,0);
  const direct={INVITATION_RECOVERY_ENABLED:'false'};
  assert.equal((await (await post(1,direct)).json()).onboarding.sent,true);
  assert.equal((await post(1,direct)).status,409);
  assert.equal((await (await post(2)).json()).onboarding.queued,true);
  assert.equal(await run(standalone,2),'disabled');
  assert.equal(await run(scheduled,2,{SHARED_INVITATION_CRON:'wrong'}),'disabled');
  assert.equal(await run(scheduled,2,{SHARED_INVITATIONS_ENABLED:'false'}),'disabled');
  const raced=await Promise.all([run(scheduled,2),run(standalone,2,{SHARED_INVITATION_SCHEDULER:'standalone'})]);
  assert.deepEqual(raced.sort(),['claim_blocked','provider_accepted']);
  await db.prepare("UPDATE ape_businesses SET status='approved' WHERE id=3").run();
  const recovery={action:'recover_invitation'};
  assert.equal((await post(3,{},recovery)).status,409);
  await db.prepare('INSERT INTO ape_customer_accounts(application_id,email) VALUES(3,?)').bind(email(3)).run();
  assert.equal((await post(3,{},recovery)).status,202);
  assert.equal((await post(3,{},recovery)).status,409);
  assert.equal(await run(standalone,3,{SHARED_INVITATION_SCHEDULER:'standalone'}),'provider_accepted');
  assert.equal((await post(4)).status,200);
  await assert.rejects(run(scheduled,4),/manual review/);
  assert.equal(await run(scheduled,4),'claim_blocked');
  assert.equal((await row('SELECT state FROM ape_shared_invitation_claims WHERE application_id=4')).state,'review');
  assert.equal((await post(5)).status,200);
  await db.prepare("UPDATE ape_businesses SET contact_email='new@example.invalid' WHERE id=5").run();
  assert.equal(await run(scheduled,5,{SHARED_INVITATION_RECIPIENT:'new@example.invalid'}),'claim_blocked');
  await db.prepare('DROP TABLE ape_replacement_invitation_retry_ledger').run();
  assert.equal((await post(6)).status,503);
  assert.equal((await row('SELECT status FROM ape_businesses WHERE id=6')).status,'pending');
  assert.equal((await row('SELECT count(*) n FROM ape_application_review_events')).n,4);
  assert.deepEqual(calls,[1,2,3,4].map(id=>['https://api.resend.com/emails','error',email(id)]));
  assert.equal((await scheduled.fetch()).status,404);
});

test('Disposable D1 accepts atomic review appends, then removes content and preserves audit', async t=>{
  const {eraseReviewContent}=await import('../lib/review-erasure.mjs');
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',d1Databases:['DB'],compatibilityDate:'2025-01-01'});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  const exec=sql=>db.prepare(sql).run();
  await exec('CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY)');
  await exec('CREATE TABLE ape_leads(id INTEGER PRIMARY KEY,business_id INTEGER)');
  for(const f of ['docs/phase8-onboarding-foundation.sql','migrations/phase9b-drafts.sql','tests/review-erasure-fixture.sql']){
    let sql='';
    for(const line of readFileSync(new URL('../'+f,import.meta.url),'utf8').split('\n')){
      if(!line.trim()||line.trimStart().startsWith('--'))continue;
      sql+=line+'\n';
      if(/^CREATE TRIGGER/.test(sql)?/END;\s*$/.test(sql):/;\s*$/.test(sql)){
        await exec(sql);
        sql='';
      }
    }
    assert.equal(sql,'');
  }
  await exec('INSERT INTO ape_businesses VALUES(1)');
  await exec('INSERT INTO ape_leads VALUES(1,1)');
  await exec("INSERT INTO ape_customer_accounts(application_id,email,status) VALUES(1,'fiction@example.invalid','active')");
  await exec("INSERT INTO ape_followup_drafts(business_id,lead_id,day,state,draft) VALUES(1,1,'2026-12-18','ready','fixture')");
  const append=value=>db.prepare("INSERT INTO review_snapshots(draft_id,revision,actor_account_id,action,subject,body) SELECT 1,1,1,'save','test',? RETURNING revision,action").bind(value).first();
  await assert.rejects(append(''));
  assert.equal((await db.prepare('SELECT count(*) n FROM review_events').first()).n,0);
  assert.deepEqual(await append('text'),{revision:1,action:'save'});
  const caseId='f'.repeat(32);
  await db.prepare('INSERT INTO review_erasure_grants VALUES(?,1,1,unixepoch()+600,1,0,1)').bind(caseId).run();
  const scope={authorized:true,caseId,leadId:1,businessId:1};
  assert.equal(await eraseReviewContent(db,scope),'erased');
  assert.equal(await eraseReviewContent(db,scope),'already_erased');
  assert.deepEqual(await db.prepare('SELECT (SELECT count(*) FROM review_events) events,(SELECT count(*) FROM review_payloads) payloads').first(),{events:1,payloads:0});
});
