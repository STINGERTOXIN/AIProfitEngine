# Phase 12C — replacement Worker source evidence

Owner-run read-only audit, 2026-12-17. Worker `ape-phase8c-replacement`, version `72c5fa97-1310-4681-9b6c-fe610f3926d8`, one module, entrypoint matched, 100% allocation and deployment ID unchanged across collection. Owner screenshot reported SHA256 `480ac95b4e094217a044db6e7485ce24cefd3a1deeeda28eca1a7b4132b37d34`. Historical GitHub file bytes at commit `ec50dca19d6baa41f4f27277e81225c70e426f50`, `workers/replacement-invitation-retry-draft.mjs`, matched exactly. Three other historical candidates did not match. Temporary account token no longer appeared in owner dashboard; backup token remained listed. This is point-in-time owner evidence, not continuous attestation.

The historical source comment says not deployed; the observed fingerprint contradicts that comment. Preserve historical bytes as evidence rather than editing that commit.

## Review and rollout gates

The matching source exposes only HTTP 404 and a scheduled handler gated by the exact string `true`. It requires the replacement flag, automatic invitations and recovery flags to be false in its own environment, onboarding enabled, and application 18. These local environment checks do not establish cross-worker exclusion. It inserts a retry ledger claim and token in a batch, then sends outside the transaction. It does not participate in the proposed shared claim protocol. A transport failure or provider rejection leads to review_required and token revocation; ambiguous acceptance must be considered before changing this behavior. A lost finalization response must never authorize a second send.

Keep replacement and retry flags disabled. Before activation, require isolated tests for shared claim contention, stale recipient/status, ambiguous provider outcome, lost prepare/finalization acknowledgment, and cross-worker lease ownership; verify current bindings, flags and deployment versions independently. No production migration, deployment, email, AI call, payment, pilot expansion or spending authorized by this record.
