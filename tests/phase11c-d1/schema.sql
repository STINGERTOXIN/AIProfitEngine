-- Synthetic fixture only, not a production migration. No real rows or credentials.
CREATE TABLE ape_businesses (id INTEGER PRIMARY KEY AUTOINCREMENT,business_name TEXT NOT NULL,contact_email TEXT NOT NULL,plan TEXT NOT NULL DEFAULT 'pilot',status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE ape_invitation_retry_history (application_id INTEGER NOT NULL REFERENCES ape_businesses(id),attempts INTEGER NOT NULL CHECK(attempts BETWEEN 1 AND 5),status TEXT NOT NULL CHECK(status='failed'),last_error_code TEXT NOT NULL,original_updated_at TEXT NOT NULL,next_attempt_at INTEGER NOT NULL,lease_id TEXT CHECK(lease_id IS NULL),lease_until INTEGER CHECK(lease_until IS NULL),archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(application_id,attempts));
CREATE TABLE ape_replacement_invitation_ledger (application_id INTEGER PRIMARY KEY REFERENCES ape_businesses(id),claim_id TEXT NOT NULL UNIQUE,status TEXT NOT NULL CHECK(status IN ('claimed','provider_accepted','review_required')),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,finished_at TEXT);
CREATE TABLE ape_replacement_invitation_retry_ledger (application_id INTEGER PRIMARY KEY REFERENCES ape_replacement_invitation_ledger(application_id),claim_id TEXT NOT NULL UNIQUE,status TEXT NOT NULL CHECK(status IN ('claimed','provider_accepted','review_required')),created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,finished_at TEXT);
-- Proposed new shared ownership state. Never execute against production from this file.
CREATE TABLE ape_shared_invitation_claims (
 application_id INTEGER PRIMARY KEY REFERENCES ape_businesses(id),
 claim_id TEXT NOT NULL UNIQUE,
 source TEXT NOT NULL CHECK(source IN ('direct','recovery')),
 lease_id TEXT,
 token_hash TEXT NOT NULL CHECK(length(token_hash)=64),
 state TEXT NOT NULL CHECK(state IN ('preparing','intent','sending','accepted','review')),
 intent_expires INTEGER NOT NULL,
 finished_at TEXT,
 CHECK((source='direct' AND lease_id IS NULL) OR (source='recovery' AND lease_id IS NOT NULL))
);
