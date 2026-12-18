# First customer privacy review

Draft for owner and legal review. Synthetic records only. No migration, purge, production query, live AI call or automated dispatch is authorized.

## Customer notice for review before publication

Your business controls which inquiries enter its workspace. Before entering any information, confirm authority to process it and give the appropriate notice. Marketing permission is separate. Exclude sensitive information, purchased lists, information about children and confidential material. The pilot is restricted to fictional leads until the owner approves real data handling.

A.P.E. would use account and login records to secure access, lead details to organize follow-ups, and drafts and revision history to support human review. Approving a draft does not send it or establish consent. If separately enabled, Cloudflare Workers AI would process a summary you supply. Leave out names, addresses, identifiers and raw correspondence. Automated checks cannot guarantee removal. Cloudflare infrastructure would host the workspace and database. Transactional mail may involve Resend. Confirm actual providers, locations, processing terms and retention before publication.

Contact hello@aiprofitengine.ai for access, correction, objections, account closure or deletion requests. Give the request type and business reference without lead content. We may need to verify identity and authority. Some records may be retained for justified security, legal or opt-out purposes. Backup copies may persist until expiry. Final notice must specify approved periods, processing roles and applicable rights before use.

## Operator workflow

1. Record a random case ID, request type, received time, applicable response deadline, assigned reviewer and verification outcome. Verify the requester through an approved channel and obtain business authority. Keep raw evidence and lookup keys in restricted systems. Never copy customer content into GitHub or operational logs.
2. Resolve tenant and lead from trusted records. Check legal holds and all related records, including duplicate imports. Scope access, correction and erasure separately. Escalate incomplete evidence, holds or rights requests promptly regardless of retention clocks. A hold can limit erasure without suspending response deadlines.
3. Proposed review triggers are 90 elapsed days after lead closure or 30 after pilot termination, whichever is earlier. Review active records for continuing need. Confirm clock sources, end dates and exceptions before adoption. Do not infer closure from last edit. These are review dates, not guaranteed purge dates.
4. For an authorized future erasure, freeze generation, edits and both reminder paths, drain in-flight work and reconcile uncertain deliveries. Preserve opt-outs, late webhook handling and deduplication. Confirm global lead ID uniqueness and non-reuse. Recheck scope, hold and locks inside the final operation.
5. Separate immutable event metadata from erasable subject/body before attempting content removal. Preserve daily quota reservations independently. Review personal actor references, provider identifiers, account sessions, challenges, logs and invitation records separately. Never disable existing review triggers. Apply a separately reviewed, tenant-scoped atomic procedure with idempotent receipts only after owner approval.
6. Verify content removal, quota continuity and unchanged neighboring tenants. Track provider actions and backup expiry separately. Keep restored snapshots quarantined until an independent current deletion ledger has been replayed and verified. Record outstanding exceptions and communicate verified results through the approved support channel. Do not mark complete while required actions remain unresolved.

## Inactive tooling and release evidence

Run `node --test tests/privacy-review.test.mjs` with Node 22. The test creates synthetic in-memory SQLite fixtures using the Phase 9B and 9C draft schemas. No live binding is needed.

- `retentionReview` consumes trusted UTC milliseconds and explicit hold and request facts. A null timestamp means the event has not occurred. Verify records when dates or hold state are unknown.
- `inspectLeadDependencies` uses one parameterized read for a single tenant and lead. It returns categories only. Treat unavailable scope, inconsistent owners and missing tables as stop conditions. Even an empty list requires manual review. This is a partial dependency inventory, without authentication or deletion authority.
- Before integration, verify deployed schema, query performance, tenant mapping, server-side operator authorization and hold sources. Rehearse reviewed changes on disposable D1 including simultaneous writes, failures and restore replay. See [Phase 10B](phase10b-erasure-architecture.md), [dispatch risks](phase10b-delivery-dependency-review.md) and [Phase 10I](phase10i-hosted-recovery-plan.md).
- The owner must approve retention periods by data class, legal review, processor terms, support ownership, backup expiry, migration and real-data scope separately. No current production setting has been verified here.

## Isolated review-content erasure candidate

Run `node --test tests/review-erasure.test.mjs` under Node 22. This exercises `lib/review-erasure.mjs` through a SQLite adapter implementing the D1 batch interface. The test uses two independent in-memory stores. It reads invented review history from the unmodified Phase 9C schema into a separate split store. The legacy source stays intact. **Erasing content from the split store does not erase legacy copies.**

The proposed store keeps draft, revision, actor, action and timestamp in immutable events. Text lives in separate payload rows. The operator must authenticate independently, verify the case and issue a random 128-bit case ID with an expiring scoped grant. An atomic insert rechecks authorization, hold, drain, generation status and ownership. Its receipt trigger removes all matching review text and clears generated text while retaining original quota rows as failed attempts. Failed is a compatibility choice to exclude scrubbed rows from ready-only reads. Separate erasures from generation failures in reporting. Actor and scope IDs remain personal data subject to approved retention.

An ambiguous result requires operator review using the original case ID. Never create a fresh case to retry. Verify the receipt, cleared drafts and payload absence. Block release if the trigger suite or foreign keys differ, if active readers or writers still use legacy content, or if restored snapshots can bypass erasure receipts.

Before deployment, independently verify any proposed schema and trigger set, restrict grant and receipt writer privileges, connect authoritative hold and authorization revocation sources, coordinate writer shutdown and rehearse on disposable D1. The fixture is not a migration. Plan an approved cutover and retirement of legacy content with backup replay and actor-reference retention controls. This operation covers draft and review text only. Lead fields, account records, providers, consent, delivery logs and backups still require the broader case workflow above.
