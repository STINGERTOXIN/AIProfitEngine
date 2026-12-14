-- Review and test in isolated D1 before production use.
-- Schema only: does not requeue, revoke tokens or send mail.
CREATE TABLE IF NOT EXISTS ape_invitation_retry_history (
 application_id INTEGER NOT NULL REFERENCES ape_businesses(id),
 attempts INTEGER NOT NULL CHECK(attempts BETWEEN 1 AND 5),
 status TEXT NOT NULL CHECK(status='failed'),
 last_error_code TEXT NOT NULL,
 original_updated_at TEXT NOT NULL,
 next_attempt_at INTEGER NOT NULL,
 lease_id TEXT CHECK(lease_id IS NULL),
 lease_until INTEGER CHECK(lease_until IS NULL),
 archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(application_id,attempts)
);
-- Operator procedure (not executable in this migration):
-- With delivery disabled, reconcile provider logs and archive the exact failed row.
-- Verify the archived row before any requeue. Retain attempts=1.
-- Require explicit budget=2, matching approved account and authorized recipient,
-- no active lease, no consumed token, and unchanged failure snapshot.
-- Do not manually delete or revoke the prior token; issuance handles revocation.
-- Do not requeue a second failure. Retain the history for audit.
