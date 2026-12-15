# Phase 10B — pilot data protection design
Status: proposed, not operational policy or legal approval. Follows #59 and #60. Synthetic-only pilot remains in force. No runtime changes, migration, real data access, emails, AI calls or paid upgrades.

## Data inventory and gaps
- privacy.html covers applications and early-access subscribers, not full customer lead processing.
- migrations/0002_ape_leadflow.sql describes an earlier account-based schema; reconcile with deployed business-based lead schema before writing deletion SQL. Do not assume schema equivalence.
- migrations/phase9b-drafts.sql stores generated draft text linked to business and lead. Phase 9B design sends a user-entered non-identifying summary to Workers AI; heuristic filtering is not a guarantee.
- migrations/phase9c-draft-reviews.sql stores subject/body and actor account in immutable revisions. Its no-update and no-delete triggers block ordinary erasure. Do not bypass triggers in production. Design a separately authorized purge or content/metadata separation migration and test in disposable D1.
- Inventory account/contact data, login challenges, sessions, rate limits, invitations, application review events, logs, backups, provider records and any legacy tables. Verify actual deployed schemas, bindings, provider terms, log fields and backup expiry without exporting personal records.

## Proposed policy decisions (owner and legal review required)
Business must establish authority and appropriate notice for lead processing; record purpose and source, distinguish processing authority from marketing consent. No purchased lists, sensitive data, minors' data or confidential information in the pilot. No real lead data until approved. No identifiers or raw inquiries in AI inputs; no AI processing of real lead summaries until provider handling and input controls are verified. Draft approval does not authorize delivery.
Proposed retention targets, not current guarantees: active leads only while needed; review closed leads and associated draft content at 90 days; review pilot termination data at 30 days; expire authentication material according to verified security settings and minimize expired records; retain only necessary non-content audit metadata for a separately approved period. Verify backup and provider retention before promising deletion deadlines. Document legal holds and exceptions. No automatic purge yet.

## Rights request and incident procedure
Use existing hello@aiprofitengine.ai contact; verify requester identity and authority without collecting unnecessary documents. Record request ID, scope, due date, decision and completion without copying lead content into tickets. Verify tenant ownership server-side. For deletion, map dependent records, suspend processing as appropriate, use tested atomic scoped deletion/redaction, verify unrelated tenants unchanged, and account for backups and providers. Restrict restoration to authorized operators; reapply verified deletion decisions before restored data is served. Escalate incidents, disable affected features, preserve minimal evidence and assess notification duties. Do not send test or incident emails under this approval.

## Isolated implementation acceptance gates
- Reconcile schemas and foreign keys; design content erasure compatible with immutable audit metadata. No blanket trigger removal or cross-tenant cascade.
- Test synthetic two-tenant fixtures, unauthorized requests, stale sessions, malformed IDs, repeated requests, transaction failure, concurrent edits, legal holds, backup restore and deletion replay.
- Verify no raw personal data in logs, AI payloads or audit metadata; verify provider settings and free-tier limits separately.
- Draft customer-facing notice and business data-processing terms; confirm roles, applicable jurisdictions, subprocessors, retention, rights and contact process with qualified legal review.
- Owner approves retention periods and implementation design before production migration; separate approval for any real lead processing, expanded access or delivery.
- Keep #59 open until operational evidence is recorded. Rollback disables affected features; never restore erased content to active service without applying deletion decisions.
