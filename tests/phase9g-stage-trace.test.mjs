import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyntheticGate, classifyLookup, classifyInsert} from './phase9g-stage-trace-fixture.mjs';

const base = {enabled:true, startsAt:1000, expiresAt:2000, now:()=>1500};
test('default-off, exact activation flag and bounded expiry',()=>{
  for(const options of [{}, {...base,enabled:false},{...base,enabled:'true'},{...base,expiresAt:901001},{...base,now:()=>2000},{...base,now:()=>999},{...base,expiresAt:NaN}]){
    assert.equal(createSyntheticGate(options).claim(),null);
  }
});
test('one claim per isolated instance; expiry also checked after claim',()=>{
  let time=1500; const events=[];
  const gate=createSyntheticGate({...base,now:()=>time,sink:e=>events.push(e)});
  const trace=gate.claim(); assert.equal(typeof trace,'function');
  assert.equal(gate.claim(),null);
  trace('lookup_started');time=2000;trace('lookup_one');
  assert.equal(events.length,1);
});
test('only fixed labels, minimal event shape, stable random correlation and cap',()=>{
  const events=[];const trace=createSyntheticGate({...base,sink:e=>events.push(e)}).claim();
  for(const value of ['private@example.invalid','a'.repeat(64),'failed_at_private','__proto__',{},undefined])trace(value);
  for(let i=0;i<30;i++)trace('lookup_one');
  assert.equal(events.length,24);
  for(const e of events){
    assert.deepEqual(Object.keys(e),['event','id','stage']);
    assert.equal(e.stage,'lookup_one');assert.equal(e.id,events[0].id);
    assert.match(e.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
  assert.notEqual(JSON.stringify(events).includes('private@example.invalid'),true);
});
test('sink errors are swallowed and still count toward cap',()=>{
  let calls=0;const trace=createSyntheticGate({...base,sink:()=>{calls++;throw Error('private failure')}}).claim();
  for(let i=0;i<30;i++)assert.doesNotThrow(()=>trace('failed_at_hash_started'));
  assert.equal(calls,24);
});
test('lookup and insert outcomes classify without serializing data',()=>{
  assert.equal(classifyLookup(null),'lookup_invalid_shape');
  assert.equal(classifyLookup([]),'lookup_zero');
  assert.equal(classifyLookup([{id:1,email:'private@example.invalid'}]),'lookup_one');
  assert.equal(classifyLookup([{},{}]),'lookup_multiple');
  assert.equal(classifyInsert(0),'insert_zero');assert.equal(classifyInsert(1),'insert_one');
  for(const v of [2,-1,'1',null,undefined])assert.equal(classifyInsert(v),'insert_unexpected');
});
