# Phase 10M — invitation ledger audit

Operator screenshots, 2026-12-16, production D1 ape-subscribers. Read-only schema and aggregate queries, followed by a join on application_id.

- Replacement ledger: one review_required record; retry ledger: one provider_accepted record. Both correspond to application 18.
- Retry history: one failed record; its application ID was not independently verified.
- Application 18 current delivery job: sent, attempts 2, last_error_code NULL.
- Both replacement ledgers have application_id primary keys, unique claim_id and status constrained to claimed, provider_accepted or review_required. Retry ledger references replacement ledger. Retry history has composite primary key (application_id, attempts), failed-only status and null-only lease fields.

The repository dashboard worker selects pending jobs for the allowed application; a sent job is not eligible. The worker does not consult legacy ledgers. Repository search located inventory documentation but did not establish the deployed legacy implementation. Provider acceptance does not prove inbox delivery. Preserve history; do not reset the sent job or issue another invitation. A future isolated regression should model legacy accepted retry plus sent job and verify no transport call or token mutation. A pending job conflicting with accepted legacy evidence needs explicit reconciliation before any runtime change. No live concurrency or deployment parity claim.

No production mutations, emails, AI calls, feature activation, pilot expansion or paid upgrades authorized by this audit.
