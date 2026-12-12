-- Apply only to isolated test database first; production requires separate approval.
CREATE TABLE IF NOT EXISTS ape_followup_drafts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 business_id INTEGER NOT NULL REFERENCES ape_businesses(id),
 lead_id INTEGER NOT NULL REFERENCES ape_leads(id),
 day TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','ready','failed')),
 draft TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(business_id,lead_id,day)
);
CREATE INDEX IF NOT EXISTS ape_followup_drafts_business_day ON ape_followup_drafts(business_id,day);

