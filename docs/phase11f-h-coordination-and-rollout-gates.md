# Phase 11F–H — isolated invitation coordination and rollout gates

The test-only coordinator wraps prepare/authorize/mock-transport/finish boundaries. It requires strict boolean opt-in, never retries a thrown or ambiguous response, and does not contain a transport implementation. The local test control worker simulates provider behavior with an in-memory counter; no real customer records, provider API, AI, or production binding is involved.

Two separately named local workers test one authorization under contention, lost committed prepare acknowledgement, lost committed send-authorization acknowledgement, provider ambiguity or rejection, final storage unavailable, lost committed final acknowledgement, repeated quarantine preserving token state, and independent applications. A reported provider acceptance is not equivalent to inbox delivery.

## Release gates (not authorization)

1. Verify the actual deployed source and active deployment identifiers for every current issuer, including legacy dashboard-only workers, against reviewed source. Dashboard flags and successful cron invocations alone do not establish code parity.
2. Plan coordinated quiescence: explicitly approve any production behavior changes; verify no in-flight sends, queue jobs or active legacy writer can bypass the new protocol. Preserve existing sent/review/accepted ledger evidence. Never reset a sent or ambiguous job automatically.
3. Review the exact additive shared-claim schema and compatibility with production D1. Back up and rehearse restoration in a disposable environment before seeking owner approval for production migrations.
4. Prove parity of the existing disabled path and feature-flag rollout with a no-send hosted isolated test. Adapt all real writers together, including standalone dashboard code; do not assume a repository merge redeploys a dashboard-managed Worker.
5. Seek separate activation authorization. Perform one controlled no-send verification before contemplating any live transport; real email, live AI, payments, pilot expansion and additional spending require separate owner approval. No production test calls or migration commands are part of this phase.

These tests do not verify distributed Cloudflare scheduling/transactions, deployed source parity, provider delivery guarantees, or real email. Existing production behavior remains unchanged.
