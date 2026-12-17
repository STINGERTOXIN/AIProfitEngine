# Phase 11C–E — isolated shared claim protocol candidate

The candidate under tests/phase11c-d1 is not imported by production entry points and must never be deployed. It uses a synthetic fixture matching the observed invitation, replacement, retry-history, application and onboarding table structures, and a proposed additional shared claim table. No real rows are copied.

- Atomic D1 batch: verify application/recipient/eligibility, legacy evidence, existing usable token, direct-versus-job ownership; create claim, account/token and durable intent together. Failed token insertion rolls back prior mutation.
- Recovery requires a matching, unexpired first-attempt job lease; historical or multi-attempt cases need explicit reconciliation. Direct cannot bypass an existing delivery job. These are deliberately conservative candidate decisions, not production behavior changes.
- Intent-to-sending compare-and-set provides one authorization before transport. A caller must never resend after ambiguous authorization or call the provider if authorization fails or throws. No actual transport is provided.
- Record acceptance or review, and finish a matching still-current recovery job atomically; lost ownership never rewrites a successor. Expired intent/sending is quarantined without invalidating tokens or reclaiming ownership.
- Recheck recipient, application and token eligibility before simulated delivery. Actual legacy writers can still bypass this protocol until all deployed issuers are quiesced and updated; a pre-send check is not sufficient to fence a legacy writer after authorization.

Deployment gate remains closed. Active deployed source parity is not established by cron success logs or dashboard configuration; use authenticated read-only source evidence before any rollout. No schema migration, cloud deployment, live email, live AI, production safeguard activation, payment activation, pilot expansion or incremental spend is included.

The fixture models two named local workers in one Miniflare runtime. It is not evidence of distributed D1 semantics, actual provider delivery, or complete integration with the legacy and active production code. A production-ready design still requires review of every issuer, disabled-path parity, coordinated rollout, separately approved schema migration, and a verified no-send staging exercise.
