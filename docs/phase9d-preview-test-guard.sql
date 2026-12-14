-- Apply ONLY to the isolated preview database, never production.
CREATE TABLE IF NOT EXISTS ape_preview_test_guard (business_id INTEGER PRIMARY KEY CHECK(business_id=9001), purpose TEXT NOT NULL CHECK(purpose='phase9d-isolated-preview'));
INSERT OR IGNORE INTO ape_preview_test_guard VALUES(9001,'phase9d-isolated-preview');
