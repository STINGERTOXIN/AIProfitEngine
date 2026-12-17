# Phase 10Y–Z: invitation writer inventory and schema mapping

Repository evidence: reviewed main after 10V–X. This is not live deployment evidence.

| Path | Role | Required shared-protocol integration |
|---|---|---|
| functions/api/admin/subscribers.js | Admin approval can queue a job or directly invoke inviteApprovedCustomer; controlled recovery can enqueue an eligible invited account | Queue only on valid admin authorization; direct path must acquire shared authorization before mutation |
| lib/onboarding-invite.mjs | Shared direct invitation path; checks allowed application, origin, recipient and mail configuration | Acquire authorization and persist intent atomically with account/token mutations |
| lib/onboarding.mjs | Account creation, revocation and hash insertion batch; also separate activation transaction | Gate issuance (not activation) on matching ownership and recipient; preserve activation semantics |
| lib/invitation-recovery.mjs + workers/invitation-recovery.mjs | Job lease + shared invitation call | Job lease does not replace the shared per-application claim; prevent retries after ambiguous intent |
| workers/invitation-recovery-dashboard.mjs | Standalone duplicate of issuer, mail and recovery code, plus opt-in legacy ledger conflict check | Apply the same transaction semantics as module path; prevent bypass after claim |
| Legacy replacement/retry deployment | Prior schema evidence in phase10m-invitation-ledger-audit.md; actual deployed implementation not established | Locate and verify all deployed writers/bindings before any activation |

The schema mapping test reads the repository's phase8-onboarding-foundation.sql and phase8-invitation-recovery.sql into in-memory SQLite with a synthetic business table. It models ownership, token revocation/insertion, rollback on duplicate token, existing recipient mismatch, non-invited account, pending application, legacy evidence, replay and unrelated application isolation. The proposed claim and legacy tables are fixtures only, not production migration SQL.

Remaining gates:
- Translate the transaction model to a D1 batch with the same fail-closed predicates and unique per-attempt identity; verify failures across separate local worker instances.
- Reconcile repository and actual deployed worker versions, legacy writer identities, database bindings and flags using read-only evidence.
- Verify schema parity and disabled path. No automated recovery of ambiguous intent.
- Never activate safeguards, send mail, migrate production data, enable payment, call live AI, expand pilot or spend more without explicit owner approval. Existing deployed behavior remains unchanged.
