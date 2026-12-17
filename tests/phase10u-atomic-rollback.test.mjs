// Synthetic SQLite only; no production bindings or transport.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('failed intent rolls back claim and permits retry on independent connection', t => {
  const dir = mkdtempSync(join(tmpdir(), 'ape-rollback-'));
  const path = join(dir, 'model.db');
  const a = new DatabaseSync(path);
  const b = new DatabaseSync(path);
  t.after(() => { a.close(); b.close(); rmSync(dir, {recursive:true, force:true}); });
  a.exec('CREATE TABLE claim(app INTEGER PRIMARY KEY, owner TEXT NOT NULL); CREATE TABLE intent(app INTEGER PRIMARY KEY, owner TEXT NOT NULL CHECK(owner != \'fail\'));');
  function attempt(db, owner) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const won = db.prepare('INSERT INTO claim VALUES (1,?) ON CONFLICT(app) DO NOTHING').run(owner).changes;
      if (won) db.prepare('INSERT INTO intent VALUES (1,?)').run(owner);
      db.exec('COMMIT');
      return won;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  assert.throws(() => attempt(a, 'fail'), /CHECK constraint failed/);
  assert.equal(b.prepare('SELECT COUNT(*) AS n FROM claim').get().n, 0);
  assert.equal(b.prepare('SELECT COUNT(*) AS n FROM intent').get().n, 0);
  assert.equal(attempt(b, 'retry'), 1);
  assert.equal(attempt(a, 'late'), 0);
  assert.deepEqual(a.prepare('SELECT * FROM claim').all(), a.prepare('SELECT * FROM intent').all());
  assert.equal(a.prepare('SELECT owner FROM claim').get().owner, 'retry');
});
