# Phase 10V–X: disposable local D1 invitation ownership model

This bundle follows the synthetic SQLite gates in 10R–U. It tests a proposed atomic claim + token intent batch in local Miniflare D1, concurrent requests to the same binding, competing owner and replay rejection, rollback after a constraint error, independent retry, legacy evidence, expiry quarantine, and missing-schema rejection.

The fixture is an isolated proposal under tests/; it must never be deployed. No production imports or real transport. Successful tests do not establish actual Cloudflare D1 distributed guarantees, cross-worker deployment parity, actual account/token schema integration, or provider exactly-once delivery. The fixture does not resolve the race while any legacy production writer bypasses shared ownership.

Next gate: inventory actual invitation writers and map the proposed transactional predicates to the actual schemas, test a shared protocol across independently configured local workers, and verify the disabled path. Only then consider a disposable remotely hosted D1 test and rollout review. No production migration, email, live AI call, safeguard activation, payment activation, pilot expansion or incremental spending without explicit owner approval.

Development may be bundled; merge only low-risk changes after all checks pass and production behavior is unchanged. Do not merge older preview-only drafts merely because the current bundle passes.
