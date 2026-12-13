-- Isolated preview only until separately approved for production.
-- Each row is an immutable revision and audit event; the latest revision is current.
CREATE TABLE IF NOT EXISTS ape_followup_draft_reviews (
 draft_id INTEGER NOT NULL REFERENCES ape_followup_drafts(id),
 revision INTEGER NOT NULL CHECK(revision >= 1),
 actor_account_id INTEGER NOT NULL REFERENCES ape_customer_accounts(id),
 action TEXT NOT NULL CHECK(action IN ('save','approve','reject')),
 subject TEXT NOT NULL CHECK(length(trim(subject)) BETWEEN 1 AND 200 AND instr(subject,char(10))=0 AND instr(subject,char(13))=0),
 body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 4000),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(draft_id,revision)
);
CREATE TRIGGER IF NOT EXISTS ape_draft_review_no_update
 BEFORE UPDATE ON ape_followup_draft_reviews BEGIN
 SELECT RAISE(ABORT,'Immutable draft review');
 END;
CREATE TRIGGER IF NOT EXISTS ape_draft_review_no_delete
 BEFORE DELETE ON ape_followup_draft_reviews BEGIN
 SELECT RAISE(ABORT,'Immutable draft review');
 END;
