-- Disposable split-store fixture only. Never run against a legacy/production database.
CREATE TABLE review_events(
  draft_id INTEGER NOT NULL REFERENCES ape_followup_drafts(id),
  revision INTEGER NOT NULL CHECK(revision>0),
  actor_account_id INTEGER NOT NULL REFERENCES ape_customer_accounts(id),
  action TEXT NOT NULL CHECK(action IN ('save','approve','reject')),
  created_at TEXT NOT NULL,
  PRIMARY KEY(draft_id,revision)
);
CREATE TABLE review_payloads(
  draft_id INTEGER NOT NULL, revision INTEGER NOT NULL,
  subject TEXT NOT NULL CHECK(length(trim(subject)) BETWEEN 1 AND 200 AND instr(subject,char(10))=0 AND instr(subject,char(13))=0),
  body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 4000),
  PRIMARY KEY(draft_id,revision),
  FOREIGN KEY(draft_id,revision) REFERENCES review_events(draft_id,revision)
);
CREATE TABLE review_erasure_grants(
  case_id TEXT PRIMARY KEY NOT NULL, business_id INTEGER NOT NULL, lead_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL, authorized INTEGER NOT NULL, hold INTEGER NOT NULL, writers_drained INTEGER NOT NULL
);
CREATE TABLE review_erasure_receipts(
  case_id TEXT PRIMARY KEY NOT NULL REFERENCES review_erasure_grants(case_id),
  business_id INTEGER NOT NULL, lead_id INTEGER NOT NULL, erased_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(business_id,lead_id)
);
CREATE TRIGGER protect_event_update BEFORE UPDATE ON review_events BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER protect_event_delete BEFORE DELETE ON review_events BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER protect_event_replace BEFORE INSERT ON review_events
WHEN EXISTS(SELECT 1 FROM review_events WHERE draft_id=NEW.draft_id AND revision=NEW.revision)
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER protect_receipt_update BEFORE UPDATE ON review_erasure_receipts BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER protect_receipt_delete BEFORE DELETE ON review_erasure_receipts BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER protect_receipt_replace BEFORE INSERT ON review_erasure_receipts
WHEN EXISTS(SELECT 1 FROM review_erasure_receipts WHERE case_id=NEW.case_id OR (business_id=NEW.business_id AND lead_id=NEW.lead_id))
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER scrub_review_content AFTER INSERT ON review_erasure_receipts BEGIN
  DELETE FROM review_payloads WHERE draft_id IN (
    SELECT id FROM ape_followup_drafts WHERE business_id=NEW.business_id AND lead_id=NEW.lead_id);
  -- Keep daily reservations. Failed rows are hidden from ready-only portal reads.
  UPDATE ape_followup_drafts SET draft=NULL,state='failed'
    WHERE business_id=NEW.business_id AND lead_id=NEW.lead_id;
  SELECT RAISE(ABORT,'incomplete') WHERE EXISTS (
    SELECT 1 FROM ape_followup_drafts d LEFT JOIN review_payloads p ON p.draft_id=d.id
    WHERE d.lead_id=NEW.lead_id AND (d.draft IS NOT NULL OR d.state!='failed' OR p.draft_id IS NOT NULL));
END;
CREATE TRIGGER block_late_review BEFORE INSERT ON review_events
WHEN EXISTS(SELECT 1 FROM ape_followup_drafts d JOIN review_erasure_receipts r ON r.lead_id=d.lead_id WHERE d.id=NEW.draft_id)
BEGIN SELECT RAISE(ABORT,'erased'); END;
CREATE TRIGGER block_late_payload BEFORE INSERT ON review_payloads
WHEN EXISTS(SELECT 1 FROM ape_followup_drafts d JOIN review_erasure_receipts r ON r.lead_id=d.lead_id WHERE d.id=NEW.draft_id)
BEGIN SELECT RAISE(ABORT,'erased'); END;
CREATE TRIGGER no_payload_edit BEFORE UPDATE ON review_payloads BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER block_new_draft BEFORE INSERT ON ape_followup_drafts
WHEN EXISTS(SELECT 1 FROM review_erasure_receipts WHERE lead_id=NEW.lead_id)
BEGIN SELECT RAISE(ABORT,'erased'); END;
CREATE TRIGGER block_draft_reuse BEFORE UPDATE ON ape_followup_drafts
WHEN NEW.id IS NOT OLD.id OR NEW.business_id IS NOT OLD.business_id OR NEW.lead_id IS NOT OLD.lead_id
 OR ((NEW.draft IS NOT NULL OR NEW.state!='failed') AND EXISTS(SELECT 1 FROM review_erasure_receipts WHERE lead_id=NEW.lead_id))
BEGIN SELECT RAISE(ABORT,'erased'); END;
CREATE TRIGGER protect_payload_delete BEFORE DELETE ON review_payloads
WHEN NOT EXISTS(SELECT 1 FROM ape_followup_drafts d JOIN review_erasure_receipts r
  ON r.lead_id=d.lead_id AND r.business_id=d.business_id WHERE d.id=OLD.draft_id)
BEGIN SELECT RAISE(ABORT,'immutable'); END;
CREATE TRIGGER protect_payload_replace BEFORE INSERT ON review_payloads
WHEN EXISTS(SELECT 1 FROM review_payloads WHERE draft_id=NEW.draft_id AND revision=NEW.revision)
BEGIN SELECT RAISE(ABORT,'immutable'); END;

-- The staged handler can read and atomically append revisions through this view.
CREATE VIEW review_snapshots AS
 SELECT e.draft_id,e.revision,e.actor_account_id,e.action,p.subject,p.body,e.created_at
 FROM review_events e JOIN review_payloads p USING(draft_id,revision);
CREATE TRIGGER append_review INSTEAD OF INSERT ON review_snapshots BEGIN
 SELECT RAISE(ABORT,'invalid review') WHERE NOT EXISTS (
   SELECT 1 FROM ape_followup_drafts d JOIN ape_customer_accounts a ON a.application_id=d.business_id
   WHERE d.id=NEW.draft_id AND d.state='ready' AND a.id=NEW.actor_account_id AND a.status='active'
    AND NEW.revision=1+COALESCE((SELECT max(revision) FROM review_events WHERE draft_id=d.id),0));
 INSERT INTO review_events VALUES(NEW.draft_id,NEW.revision,NEW.actor_account_id,NEW.action,CURRENT_TIMESTAMP);
 INSERT INTO review_payloads VALUES(NEW.draft_id,NEW.revision,NEW.subject,NEW.body);
END;
