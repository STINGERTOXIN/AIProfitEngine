-- Proposed isolated migration. Do not apply to production without approval.
CREATE TABLE IF NOT EXISTS ape_replacement_invitation_ledger (
 application_id INTEGER PRIMARY KEY REFERENCES ape_businesses(id),
 claim_id TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL CHECK(status IN ('claimed','provider_accepted','review_required')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 finished_at TEXT
);
