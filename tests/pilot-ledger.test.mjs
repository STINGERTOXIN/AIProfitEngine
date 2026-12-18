import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {registerPilot,reconcileCapture,recordReversal} from '../lib/pilot-ledger.mjs';
import {fixture,now} from './paypal-fixture.mjs';

const {Miniflare}=createRequire(import.meta.url)('miniflare');
async function setup(t) {
  const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',
    compatibilityDate:'2025-01-01',d1Databases:['DB']});
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  const sql=readFileSync(new URL('pilot-ledger-fixture.sql',import.meta.url),'utf8');
  for(const line of sql.split(';').filter(s=>s.trim())) await db.prepare(line).run();
  return db;
}

function buyer(n=1) {
  const {order,merchantId,event,snapshot,unit,capture}=fixture();
  order.businessId=n;
  order.orderId=unit.custom_id='order'+n;
  order.checkoutId=snapshot.id=event.resource.supplementary_data.related_ids.order_id='checkout'+n;
  capture.id=event.resource.id='capture'+n;
  event.id='event'+n;
  const ref={...order,merchantId};
  const assent={accepted:true,businessId:n,amountMinor:3900,currency:'USD',recurring:false,
    terms:'terms_1',privacy:'privacy_1',refund:'refund_1'};
  const hooks={verify:async()=>event,lookup:async id=>id===snapshot.id?snapshot:null,now:now+30};
  const reversal={...order,eventId:'reverse'+n,at:now+10,kind:'refunded'};
  const settle=db=>reconcileCapture(db,ref,hooks);
  return {ref,assent,event,snapshot,capture,hooks,reversal,settle};
}

test('versioned assent, unique business and exact authenticated settlement under contention',async t=>{
  const db=await setup(t);
  const {ref,assent,hooks,settle}=buyer();
  for(const change of [{accepted:false},{businessId:2},{amountMinor:7900},{privacy:''},{recurring:true}])
    await assert.rejects(registerPilot(db,ref,{...assent,...change}));
  assert.equal(await registerPilot(db,ref,assent),'registered');
  assert.equal(await registerPilot(db,{...ref,orderId:'other',checkoutId:'other'},assent),'review_required');
  assert.equal(await reconcileCapture(db,ref,{...hooks,verify:async()=>null}),'blocked');
  assert.equal(await reconcileCapture(db,{...ref,businessId:3},hooks),'review_required');
  assert.deepEqual((await Promise.all([settle(db),settle(db)])).sort(),['duplicate','recorded']);
  assert.equal(await db.prepare('SELECT count(*) n FROM pilot_receipts').first('n'),1);
  assert.equal(await db.prepare('SELECT terms_version FROM pilot_orders').first('terms_version'),'terms_1');
});

test('collision across orders places both on hold and records no second payment',async t=>{
  const db=await setup(t);
  for(const key of ['capture','event']){
    const n=key==='capture'?1:3;
    const a=buyer(n),b=buyer(n+1);
    for(const p of [a,b])await registerPilot(db,p.ref,p.assent);
    assert.equal(await a.settle(db),'recorded');
    if(key==='capture') b.capture.id=b.event.resource.id=a.capture.id;
    else b.event.id=a.event.id;
    assert.equal(await b.settle(db),'review_required');
    assert.equal(await a.settle(db),'review_required');
  }
  assert.equal(await db.prepare('SELECT sum(held) n FROM pilot_orders').first('n'),4);
  assert.equal(await db.prepare('SELECT count(*) n FROM pilot_receipts').first('n'),2);
});

test('refund before settlement, dispute, and unverifiable totals cannot yield a paid result',async t=>{
  const db=await setup(t);
  for(const n of [1,2,3]){
    const p=buyer(n);
    await registerPilot(db,p.ref,p.assent);
    if(n===3){
      p.event.resource.amount.value='38.00';
      assert.equal(await p.settle(db),'review_required');
      p.event.resource.amount.value='39.00';
      assert.equal(await p.settle(db),'review_required');
      continue;
    }
    if(n===2){
      assert.equal(await p.settle(db),'recorded');
      p.reversal.kind='disputed';
    }
    const state=n===1?'refunded':'review_required';
    assert.equal(await recordReversal(db,p.ref,p.reversal,p.capture.id,now+20),state);
    assert.equal(await p.settle(db),state);
  }
});

test('lost acknowledgement reconciles against original event without restarting the term',async t=>{
  const db=await setup(t);
  const p=buyer();
  await registerPilot(db,p.ref,p.assent);
  const lost={prepare:sql=>db.prepare(sql),batch:async ops=>{await db.batch(ops);throw Error('ack lost');}};
  assert.equal(await p.settle(lost),'storage_unknown');
  p.hooks.now+=86400;
  assert.equal(await p.settle(db),'duplicate');
  assert.equal(await db.prepare('SELECT occurred_at FROM pilot_receipts').first('occurred_at'),now);
  p.event.id='late';
  p.capture.update_time=p.event.resource.update_time='2026-12-01T00:00:01Z';
  assert.equal(await p.settle(db),'review_required');
});
