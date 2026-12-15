# Production inventory evidence — 2026-12-15
Operator screenshots of read-only sqlite_schema queries in ape-subscribers show these 23 distinct tables:
- _cf_KV
- ape_activation_tokens
- ape_application_review_events
- ape_businesses
- ape_customer_accounts
- ape_customer_followup_sent
- ape_customer_login_challenges
- ape_customer_sessions
- ape_followup_draft_reviews
- ape_followup_drafts
- ape_followup_jobs
- ape_invitation_delivery_jobs
- ape_invitation_retry_history
- ape_leads
- ape_login_codes
- ape_login_limits
- ape_login_rate_limits
- ape_login_sessions
- ape_reminder_sent
- ape_replacement_invitation_ledger
- ape_replacement_invitation_retry_ledger
- sqlite_sequence
- subscribers

Both ape_draft_review_no_delete and ape_draft_review_no_update triggers visible. No customer rows inspected. Table names alone do not establish foreign keys, column types, active delivery status or retention. Next obtain column and foreign-key metadata for lead, draft, followup and reminder tables; reconcile legacy authentication separately. No production mutation authorized.
