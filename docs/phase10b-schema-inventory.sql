-- Read-only metadata inventory. No customer rows, credentials or mutations.
SELECT name,type,tbl_name,sql FROM sqlite_schema
WHERE type IN ('table','index','trigger','view')
AND name NOT LIKE 'sqlite_%'
ORDER BY type,name;
-- Run separately if console does not support multiple statements.
PRAGMA foreign_key_list('ape_leads');
PRAGMA foreign_key_list('ape_followup_drafts');
PRAGMA foreign_key_list('ape_followup_draft_reviews');
