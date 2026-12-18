import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { inspectLeadDependencies, retentionReview } from '../lib/privacy-review.mjs';

test('retention deadlines prompt review only, including holds and rights requests', () => {
  const day = 86400000, now = 20000 * day;
  const check = facts => retentionReview({ now, closedAt: null, terminatedAt: null,
    hold: false, rightsRequest: false, ...facts });
  for (const [field, days] of [['closedAt', 90], ['terminatedAt', 30]]) {
    const start = now - days * day;
    assert.equal(check({ [field]: start + 1 }), 'monitor');
    assert.equal(check({ [field]: start }), 'retention_review');
    assert.equal(check({ [field]: start, hold: true }), 'hold_review');
    for (const invalid of [now + 1, undefined, 'yesterday', 0]) {
      assert.equal(check({ [field]: invalid }), 'verify_records');
    }
  }
  assert.equal(check({ rightsRequest: true }), 'rights_review');
  assert.equal(check({ hold: undefined }), 'verify_records');
});

test('scoped read-only dependency report protects content and fails closed on drift', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY);
    CREATE TABLE ape_customer_accounts(id INTEGER PRIMARY KEY);
    CREATE TABLE ape_leads(id INTEGER PRIMARY KEY, business_id, email_opt_in, email_unsubscribed);
    CREATE TABLE ape_followup_jobs(lead_id);
    CREATE TABLE ape_customer_followup_sent(lead_id, recipient);
    CREATE TABLE ape_reminder_sent(lead_id);
    INSERT INTO ape_businesses VALUES(1),(2);
    INSERT INTO ape_customer_accounts VALUES(1);
    INSERT INTO ape_leads VALUES(10,1,0,1),(20,2,0,0);
    INSERT INTO ape_followup_jobs VALUES(10);
    INSERT INTO ape_customer_followup_sent VALUES(10,'synthetic@example.invalid');
    INSERT INTO ape_reminder_sent VALUES(10);`);
  for (const migration of ['phase9b-drafts', 'phase9c-draft-reviews']) {
    db.exec(readFileSync(new URL('../migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  db.exec(`INSERT INTO ape_followup_drafts(id,business_id,lead_id,day,state,draft)
    VALUES(1,1,10,'2026-01-01','ready','synthetic'),(2,1,10,'2026-01-02','pending',NULL);
    INSERT INTO ape_followup_draft_reviews(draft_id,revision,actor_account_id,action,subject,body)
    VALUES(1,1,1,'save','private','content');
    PRAGMA query_only=ON;`);
  const adapter = { prepare: sql => ({ bind: (...args) => ({ first: () => db.prepare(sql).get(...args) }) }) };
  const inspect = (businessId, leadId) => inspectLeadDependencies(adapter, { businessId, leadId });
  assert.deepEqual(await inspect(1, 10), { state: 'manual_review', dependencies: [
    'consent', 'draft_quota', 'pending_generation', 'immutable_review', 'followup_jobs',
    'customer_ledger', 'reminder_ledger'] });
  assert.deepEqual(await inspect(2, 20), { state: 'manual_review', dependencies: [] });
  for (const lead of [20, 999, -1, '10', 1.5, 2 ** 53]) {
    assert.deepEqual(await inspect(1, lead), { state: 'unavailable' });
  }
  db.exec('PRAGMA query_only=OFF; UPDATE ape_followup_drafts SET business_id=2 WHERE id=1');
  assert.deepEqual(await inspect(1, 10), { state: 'verify_dependencies' });
  db.exec('DROP TABLE ape_reminder_sent');
  assert.deepEqual(await inspect(2, 20), { state: 'verify_dependencies' });
});
