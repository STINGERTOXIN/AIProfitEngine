// Execute only in a disposable local Miniflare runtime.
import { Miniflare } from 'miniflare';
import assert from 'node:assert/strict';
const mf = new Miniflare({modules:true,scriptPath:'worker.mjs',compatibilityDate:'2025-01-01',d1Databases:['TEST_DB']});
async function call(op,args={}) {
  const response=await mf.dispatchFetch('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op,...args})});
  if (!response.ok) throw Error('local fixture response '+response.status);
  return response.json();
}
try {
  await call('init');
  // Concurrent requests, same D1 binding, both possible arrival orders.
  for(let app=1;app<=8;app++){
    const owners=app%2?['legacy','recovery']:['recovery','legacy'];
    const results=await Promise.all(owners.map(owner=>call('attempt',{app,owner})));
    assert.equal(results.filter(Boolean).length,1);
    const winner=owners[results.indexOf(true)];
    assert.equal(await call('attempt',{app,owner:winner}),false);
    assert.equal(await call('accept',{app,owner:owners[results.indexOf(false)]}),0);
    assert.equal(await call('accept',{app,owner:winner}),1);
  }
  assert.deepEqual(await Promise.all([call('attempt',{app:9,owner:'A'}),call('attempt',{app:10,owner:'B'})]),[true,true]);
  await assert.rejects(call('attempt',{app:11,owner:'fail'}));
  let snapshot=await call('snapshot');
  assert.equal(snapshot.claims.some(row=>row.app===11),false);
  assert.equal(snapshot.tokens.some(row=>row.app===11),false);
  assert.equal(await call('attempt',{app:11,owner:'retry'}),true);
  await call('legacy',{app:12});
  assert.equal(await call('attempt',{app:12,owner:'blocked'}),false);
  assert.equal(await call('attempt',{app:13,owner:'ambiguous'}),true);
  assert.equal(await call('recover',{now:9}),0);
  assert.equal(await call('accept',{app:13,owner:'ambiguous',now:10}),0);
  assert.equal(await call('recover',{now:10}),4);
  assert.equal(await call('recover',{now:20}),0);
  assert.equal(await call('attempt',{app:13,owner:'new',now:20}),false);
  assert.equal(await call('attempt',{app:13,owner:'ambiguous',now:20}),false);
  snapshot=await call('snapshot');
  assert.equal(snapshot.claims.find(row=>row.app===13).state,'review');
  assert.equal(snapshot.claims.filter(row=>row.state==='accepted').length,8);
  assert.deepEqual(snapshot.claims.map(({app,owner})=>({app,owner})),snapshot.tokens);
  await call('missing');
  await assert.rejects(call('attempt',{app:14,owner:'blocked'}));
  assert.deepEqual(await call('snapshot'),snapshot);
  console.log('Local D1 model: contention, replay, rollback, retry, isolation, legacy evidence, quarantine and missing schema passed');
} finally { await mf.dispose(); }
