import {inspectRecovery,stores,ledgerDigest} from '../candidates/privacy/restore.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {demoFixture} from './onboarding-demo-fixture.mjs';
import {hashToken} from '../lib/onboarding.mjs';
import {intake,monitor,exportStep} from '../candidates/privacy/desk.mjs';

async function setup(t) {
  const {sql:db}=demoFixture(t,true);
  db.exec(readFileSync(new URL('privacy-desk-fixture.sql',import.meta.url),'utf8'));
  const now=db.prepare('SELECT unixepoch() n').get().n;
  const ref=intake(db,'export',now,now+86400);
  db.exec(`INSERT INTO ape_customer_accounts(id,application_id,email,status)
    VALUES(1,9001,'tenant-a@example.invalid','active'),(2,9002,'tenant-b@example.invalid','active');
    INSERT INTO ape_leads(id,business_id,customer_name) VALUES(2,9001,'Example');
    INSERT INTO ape_followup_drafts(business_id,lead_id,day,state,draft)
      VALUES(9001,2,'2026-01-01','ready','ours'),(9002,1,'2026-01-01','ready','other private');
    INSERT INTO review_snapshots(draft_id,revision,actor_account_id,action,subject,body)
      VALUES(1,1,1,'save','Estimate','First'),(2,1,2,'save','Other','Other body');`);
  db.prepare('INSERT INTO desk_authority VALUES(?,1,9001,?,?,0)').run(ref,now+600,now+600);
  const token=n=>String(n).repeat(64);
  for(const n of [1,2]){
    db.prepare('INSERT INTO ape_customer_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)')
      .run(await hashToken(token(n)),n,now+600);
    db.prepare('INSERT INTO desk_staff VALUES(?,?,?,?)')
      .run(n+10,await hashToken(token(n+2)),now+600,n===1?'prepare':'review');
  }
  const step=(staff,priorDigest=null,customer=1)=>exportStep(db,{ref,customerToken:token(customer),staffToken:token(staff),priorDigest});
  return {db,ref,now,step};
}

test('intake keeps the original deadline during holds and escalates unknown dates',async t=>{
  const {db,ref,now}=await setup(t);
  intake(db,'erase',now);
  intake(db,'access',now,now+200000);
  db.exec('UPDATE desk_authority SET hold=1');
  assert.throws(()=>db.prepare('UPDATE desk_cases SET due=due+1 WHERE ref=?').run(ref));
  assert.throws(()=>intake(db,'unknown',now));
  assert.deepEqual(monitor(db,now),{unassigned:1,overdue:0,dueSoon:1,pending:1});
  assert.deepEqual(monitor(db,now+86400),{unassigned:1,overdue:1,dueSoon:0,pending:1});
});

test('business export includes only scoped fields and requires a distinct reviewer',async t=>{
  const {step}=await setup(t);
  assert.equal((await step(4)).state,'blocked');
  const item=await step(3);
  assert.equal(item.state,'prepared');
  assert.doesNotMatch(item.preview,/Other|private|actor_account_id|token_hash|tenant-a/i);
  const {leads,drafts,revisions}=JSON.parse(item.preview);
  assert.deepEqual(leads.map(r=>r.customer_name),['Example']);
  assert.deepEqual(drafts.map(r=>r.draft),['ours']);
  assert.deepEqual(revisions.map(r=>r.body),['First']);
  assert.equal((await step(4,'wrong')).state,'blocked');
  const released=await step(4,item.digest);
  assert.equal(released.content,item.preview);
  assert.equal((await step(4,item.digest)).state,'blocked');
});

test('blocked attempts expose no identity or content and recheck authority before release',async t=>{
  const {step}=await setup(t);
  const blocked={state:'blocked',signal:'scope_or_authority_review'};
  assert.deepEqual(await step(3,null,2),blocked);

  for(const change of [
    'UPDATE desk_authority SET hold=1','UPDATE desk_authority SET hold=NULL',
    'UPDATE desk_authority SET verified_until=0','UPDATE desk_authority SET mandate_until=0',
    'UPDATE desk_authority SET business=9002','UPDATE desk_staff SET expires=1',
    "UPDATE desk_staff SET role='review' WHERE principal=11",
    "UPDATE ape_customer_accounts SET status='disabled' WHERE id=1",
    'UPDATE ape_customer_sessions SET revoked_at=CURRENT_TIMESTAMP',
    "UPDATE ape_leads SET notes='changed' WHERE id=2",
    'DELETE FROM desk_authority'
  ]){
    const scenario=await setup(t);
    const {digest}=await scenario.step(3);
    scenario.db.exec(change);
    const staff=change.includes("role=")?3:4;
    assert.deepEqual(await scenario.step(staff,digest),blocked,change);
  }
});


test('recovery rejects stale evidence, missing stores and residual copies in every store',()=>{
  const ledger={business:1,version:11,deleted:[2,5]};
  const checkpoint={business:1,version:11,count:2,digest:ledgerDigest(ledger)};
  const inventory={business:1,version:11,stores:Object.fromEntries(stores.map(s=>[s,[1,4]]))};
  const stop={state:'quarantined',signal:'restore_incident'};
  for(const source of [null,{...ledger,version:10},{...ledger,business:2},{...ledger,deleted:[2]},{...ledger,deleted:[2,9]}])
    assert.deepEqual(inspectRecovery(checkpoint,source,inventory),stop);
  for(const store of stores){
    const copy=structuredClone(inventory);
    copy.stores[store].push(5);
    assert.deepEqual(inspectRecovery(checkpoint,ledger,copy),stop);
    delete copy.stores[store];
    assert.deepEqual(inspectRecovery(checkpoint,ledger,copy),stop);
  }
  assert.equal(inspectRecovery(checkpoint,ledger,inventory).state,'awaiting_independent_review');
});
