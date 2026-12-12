# Phase 9B: draft-only follow-up pilot
Default off. No email delivery, consent changes, paid plan upgrade or production migration.
The customer types a non-identifying summary of their inquiry, confirms it contains no personal or confidential information, then generates and reviews a draft. Stored names, email, contact, notes and raw inquiries are not passed to the AI. Identifier filtering is heuristic, not a guarantee. AI output is untrusted and must be reviewed before use.
The pilot is limited to one explicitly allowlisted business, five attempts per UTC day, one per lead per day. Failures count; pending rows are not retried. Drafts are stored separately from leads and listed only to an authorized account. No automatic sending endpoint.
## Deployment gates
1. Review draft PR and CI. Keep production flag absent/false.
2. Apply migrations/phase9b-drafts.sql to an isolated D1 database only; bind that database to a restricted preview and seed fictional leads/accounts.
3. Configure Workers AI binding AI on restricted preview; confirm free plan, supported model and data handling. Set CUSTOMER_DRAFTS_ENABLED=true and CUSTOMER_DRAFTS_PILOT_BUSINESS_ID to the isolated test business ID. Existing login and leads flags must be enabled there.
4. Verify actual model response, quota, disabled and wrong-tenant paths, saved draft, and sign-out. No real contact details or emails.
5. Separate authorization required before production migration/activation. Rollback: disable CUSTOMER_DRAFTS_ENABLED; do not drop tables or delete data.
