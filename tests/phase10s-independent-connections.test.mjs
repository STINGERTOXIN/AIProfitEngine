// Synthetic file-backed model only; no production bindings or transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ape-claim-'));
  const a = new DatabaseSync(join(dir,'model.db'));
  const b = new DatabaseSync(join(dir,'model.db'));
  t.after(()=>{ a.close(); b.close(); rmSync(dir,{recursive:true,force:true}); });
  a.exec("PRAGMA journal_mode=WAL; CREATE TABLE claim(app INTEGER PRIMARY KEY, owner TEXT NOT NULL, state TEXT NOT NULL, expires INTEGER NOT NULL); CREATE TABLE token(app INTEGER PRIMARY KEY, owner TEXT NOT NULL);");
  for(const db of [a,b]) db.exec('PRAGMA busy_timeout=0');
  return [a,b];
}
const acquire=(db,owner)=>db.prepare("INSERT INTO claim VALUES (1,?,'claimed',10) ON CONFLICT(app) DO NOTHING").run(owner).changes;
function intent(db,owner,now) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const n=db.prepare("UPDATE claim SET state='intent' WHERE app=1 AND owner=? AND state='claimed' AND expires>?").run(owner,now).changes;
    if(n) db.prepare('INSERT INTO token VALUES (1,?)').run(owner);
    db.exec('COMMIT'); return n;
  } catch(e) { db.exec('ROLLBACK'); throw e; }
}
for(const reverse of [false,true]) test('independent writers, reverse='+reverse,t=>{
  const pair=fixture(t); const [a,b]=reverse?pair.reverse():pair;
  a.exec('BEGIN IMMEDIATE');
  assert.equal(acquire(a,'first'),1);
  assert.throws(()=>acquire(b,'second'),/locked|busy/i);
  assert.equal(b.prepare('SELECT COUNT(*) n FROM claim').get().n,0);
  a.exec('COMMIT');
  assert.equal(acquire(b,'second'),0);
  assert.equal(intent(b,'second',0),0);
  assert.equal(intent(a,'first',0),1);
  assert.equal(intent(b,'first',0),0);
  assert.equal(b.prepare('SELECT owner FROM token').get().owner,'first');
});
test('rollback releases ownership without token residue',t=>{
  const [a,b]=fixture(t);
  a.exec('BEGIN IMMEDIATE'); acquire(a,'first'); a.exec('ROLLBACK');
  assert.equal(acquire(b,'second'),1);
  assert.equal(intent(a,'first',0),0);
  assert.equal(intent(b,'second',0),1);
});
test('expired persisted intent is quarantined across connections',t=>{
  const [a,b]=fixture(t);
  acquire(a,'first'); assert.equal(intent(a,'first',0),1);
  b.prepare("UPDATE claim SET state='review' WHERE expires<=? AND state IN ('claimed','intent')").run(10);
  assert.equal(acquire(a,'second'),0);
  assert.equal(intent(a,'first',10),0);
  assert.equal(a.prepare('SELECT state FROM claim').get().state,'review');
  assert.equal(a.prepare('SELECT COUNT(*) n FROM token').get().n,1);
});
