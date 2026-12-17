// Proposal model only: no production imports, migrations, network or credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE legacy (application INTEGER PRIMARY KEY);
    CREATE TABLE claim (application INTEGER PRIMARY KEY, owner TEXT UNIQUE NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('claimed','intent','accepted','review')), expires INTEGER NOT NULL);
    CREATE TABLE token (application INTEGER PRIMARY KEY, owner TEXT NOT NULL);
  `);
  let sends = 0;
  const acquire = (app, owner, now = 0) => db.prepare(
    "INSERT INTO claim SELECT ?,?,'claimed',? WHERE NOT EXISTS (SELECT 1 FROM legacy WHERE application=?) ON CONFLICT(application) DO NOTHING"
  ).run(app,owner,now+10,app).changes === 1;
  const intent = (app, owner, now = 0) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const changed = db.prepare("UPDATE claim SET state='intent' WHERE application=? AND owner=? AND state='claimed' AND expires>? AND NOT EXISTS (SELECT 1 FROM legacy WHERE application=?)").run(app,owner,now,app).changes;
      if (changed) db.prepare('INSERT INTO token VALUES (?,?)').run(app,owner);
      db.exec('COMMIT');
      return changed === 1;
    } catch(e) { db.exec('ROLLBACK'); throw e; }
  };
  // A successful intent transition authorizes exactly one attempt in this model.
  const attempt = (app, owner, now=0, crash=false) => {
    if (!intent(app,owner,now)) return false;
    sends++;
    if (!crash) db.prepare("UPDATE claim SET state='accepted' WHERE application=? AND owner=? AND state='intent'").run(app,owner);
    return true;
  };
  const recover = now => db.prepare("UPDATE claim SET state='review' WHERE expires<=? AND state IN ('claimed','intent')").run(now);
  return {db,acquire,intent,attempt,recover,sends:()=>sends};
}
for (const order of [['legacy','recovery'],['recovery','legacy']]) {
  test('exclusive ownership: '+order.join(' then '), t => {
    const f=fixture(t);
    assert.equal(f.acquire(1,order[0]),true);
    assert.equal(f.acquire(1,order[1]),false);
    assert.equal(f.attempt(1,order[1]),false);
    assert.equal(f.attempt(1,order[0]),true);
    assert.equal(f.attempt(1,order[0]),false);
    assert.equal(f.sends(),1);
    assert.equal(f.db.prepare('SELECT owner FROM token').get().owner,order[0]);
  });
}
test('expired owner cannot mutate tokens or transport', t=>{
  const f=fixture(t); f.acquire(1,'old');
  assert.equal(f.attempt(1,'old',10),false);
  f.recover(10); assert.equal(f.acquire(1,'new',10),false);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM token').get().n,0);
  assert.equal(f.sends(),0);
});
test('ambiguous transport is quarantined, not retried', t=>{
  const f=fixture(t); f.acquire(1,'first');
  assert.equal(f.attempt(1,'first',0,true),true);
  f.recover(10); f.recover(20);
  assert.equal(f.db.prepare('SELECT state FROM claim').get().state,'review');
  assert.equal(f.acquire(1,'second',20),false);
  assert.equal(f.attempt(1,'first',20),false);
  assert.equal(f.sends(),1);
});
test('persisted intent without transport also fails closed', t=>{
  const f=fixture(t); f.acquire(1,'first'); assert.equal(f.intent(1,'first'),true);
  f.recover(10); assert.equal(f.acquire(1,'second',10),false);
  assert.equal(f.sends(),0);
});
test('legacy evidence blocks acquisition and token mutation', t=>{
  const f=fixture(t); f.db.exec('INSERT INTO legacy VALUES (1)');
  assert.equal(f.acquire(1,'first'),false);
  assert.equal(f.acquire(2,'second'),true);
  f.db.exec('INSERT INTO legacy VALUES (2)');
  assert.equal(f.attempt(2,'second'),false);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM token').get().n,0);
  assert.equal(f.sends(),0);
});
test('unrelated applications retain independent ownership', t=>{
  const f=fixture(t); f.acquire(1,'one'); f.acquire(2,'two');
  assert.equal(f.attempt(1,'one'),true);
  assert.equal(f.attempt(2,'two'),true);
  assert.equal(f.sends(),2);
});
test('missing claim schema fails closed', t=>{
  const f=fixture(t); f.db.exec('DROP TABLE claim');
  assert.throws(()=>f.acquire(1,'one'));
  assert.throws(()=>f.attempt(1,'one'));
  assert.equal(f.sends(),0);
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM token').get().n,0);
});
