import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { eraseReviewContent } from '../lib/review-erasure.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const scope = { authorized: true, caseId: 'a'.repeat(32), businessId: 1, leadId: 10 };

function setup(t) {
  const db = new DatabaseSync(':memory:');
  const source = new DatabaseSync(':memory:');
  t.after(() => { db.close(); source.close(); });
  for (const conn of [db, source]) {
    conn.exec(`PRAGMA foreign_keys=ON;
      CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY);
      CREATE TABLE ape_leads(id INTEGER PRIMARY KEY, business_id INTEGER REFERENCES ape_businesses);
      INSERT INTO ape_businesses VALUES(1),(2);
      INSERT INTO ape_leads VALUES(10,1),(20,2);`);
    conn.exec(read('../docs/phase8-onboarding-foundation.sql'));
    conn.exec(read('../migrations/phase9b-drafts.sql'));
    conn.exec(`INSERT INTO ape_customer_accounts(application_id,email) VALUES(1,'a@example.invalid'),(2,'b@example.invalid');
      INSERT INTO ape_followup_drafts(business_id,lead_id,day,state,draft)
      VALUES(1,10,'2026-01-01','ready','first'),(2,20,'2026-01-01','ready','second');`);
  }
  source.exec(read('../migrations/phase9c-draft-reviews.sql'));
  source.exec(`INSERT INTO ape_followup_draft_reviews(draft_id,revision,actor_account_id,action,subject,body)
    VALUES(1,1,1,'save','one','text'),(1,2,1,'approve','one','text'),(2,1,2,'save','two','other');`);
  db.exec(read('./review-erasure-fixture.sql'));
  // Only copy invented records. Legacy immutability is never disabled.
  for (const row of source.prepare('SELECT * FROM ape_followup_draft_reviews').all()) {
    db.prepare('INSERT INTO review_events VALUES(?,?,?,?,?)')
      .run(row.draft_id, row.revision, row.actor_account_id, row.action, row.created_at);
    db.prepare('INSERT INTO review_payloads VALUES(?,?,?,?)')
      .run(row.draft_id, row.revision, row.subject, row.body);
  }
  db.prepare('INSERT INTO review_erasure_grants VALUES(?,1,10,unixepoch()+600,1,0,1)').run(scope.caseId);
  const adapter = {
    prepare: sql => ({ bind: (...args) => () => ({ success: true, results: db.prepare(sql).all(...args) }) }),
    batch(ops) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = ops.map(op => op());
        db.exec('COMMIT');
        return results;
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  };
  return { db, adapter, all: sql => db.prepare(sql).all() };
}

test('erasure preserves revisions, quotas and neighboring tenant, denies replay and stale writes', async t => {
  const { db, adapter, all } = setup(t);
  const events = all('SELECT * FROM review_events');
  assert.equal(await eraseReviewContent(adapter, scope), 'erased');
  assert.equal(await eraseReviewContent(adapter, scope), 'already_erased');
  assert.deepEqual(all('SELECT * FROM review_events'), events);
  assert.deepEqual(all('SELECT body FROM review_payloads').map(r => r.body), ['other']);
  assert.deepEqual(all('SELECT * FROM ape_followup_drafts ORDER BY id').map(r => [r.state, r.draft]),
    [['failed', null], ['ready', 'second']]);
  assert.throws(() => db.exec("UPDATE review_events SET action='save'"), /immutable/);
  assert.throws(() => db.exec('DELETE FROM review_events'), /immutable/);
  assert.throws(() => db.exec("INSERT INTO review_payloads VALUES(1,1,'late','content')"), /erased/);
  assert.throws(() => db.exec("UPDATE ape_followup_drafts SET draft='late' WHERE id=1"), /erased/);
  assert.deepEqual(all('PRAGMA foreign_key_check'), []);
});

test('unauthorized, wrong tenant, expired, held, in-flight or mismatched records stay intact', async t => {
  const { db, adapter, all } = setup(t);
  for (const invalid of [{ authorized: false }, { businessId: 2 }, { leadId: 20 }, { caseId: '' }]) {
    assert.equal(await eraseReviewContent(adapter, { ...scope, ...invalid }), 'blocked');
  }
  for (const statement of ['DROP TRIGGER scrub_review_content',
    'CREATE TABLE ape_followup_draft_reviews(draft_id INTEGER)',
    'UPDATE review_erasure_grants SET hold=1', 'UPDATE review_erasure_grants SET authorized=0',
    'UPDATE review_erasure_grants SET writers_drained=0', 'UPDATE review_erasure_grants SET expires_at=0',
    "UPDATE ape_followup_drafts SET state='pending' WHERE id=1",
    'UPDATE ape_customer_accounts SET application_id=3 WHERE id=1']) {
    db.exec('SAVEPOINT scenario; INSERT INTO ape_businesses VALUES(3);' + statement);
    assert.equal(await eraseReviewContent({ ...adapter, batch: ops => ops.map(op => op()) }, scope), 'blocked');
    db.exec('ROLLBACK TO scenario; RELEASE scenario');
  }
  assert.equal(all('SELECT * FROM review_payloads').length, 3);
});

test('failure after payload removal rolls back and lost acknowledgement requires reconciliation', async t => {
  const { db, adapter, all } = setup(t);
  db.exec("CREATE TRIGGER fail BEFORE UPDATE ON ape_followup_drafts BEGIN SELECT RAISE(ABORT,'fault'); END");
  assert.equal(await eraseReviewContent(adapter, scope), 'review_required');
  assert.equal(all('SELECT * FROM review_erasure_receipts').length, 0);
  assert.equal(all('SELECT * FROM review_payloads').length, 3);
  db.exec('DROP TRIGGER fail');
  const lost = { ...adapter, batch(ops) { adapter.batch(ops); throw Error('lost'); } };
  assert.equal(await eraseReviewContent(lost, scope), 'review_required');
  assert.equal(await eraseReviewContent(adapter, scope), 'already_erased');
  assert.equal(all('SELECT * FROM review_erasure_receipts').length, 1);
});
