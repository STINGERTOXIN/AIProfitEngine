# Phase 9G — bounded login stage tracing (draft)

Production evidence in PR #54 narrows the failure to account lookup completion or challenge issuance; isolated hosted and exact-profile tests passed. Existing Phase 9E tracing does not distinguish token generation, hashing and INSERT. Do not infer a root cause from aggregate D1 telemetry.

## Proposed instrumentation
Use a new default-off flag, independent of Phase 9E. Require a short explicit expiry (maximum 15 minutes from enablement) and an operator-controlled single-request gate before any production activation. Do not expose a public diagnostic endpoint or change response status, body, timing policy, eligibility, rate limits, waitUntil, SQL or email behavior. Keep production activation out of this draft. No schema changes.

Emit only fixed allowlisted stage labels and a random ephemeral correlation ID, never account IDs, email, IP, request headers, token/hash, SQL parameters, provider response or exception details. Bound to at most 24 events per authorized request. Distinguish lookup_started, lookup_zero, lookup_one, lookup_multiple, lookup_invalid_shape, account_id_invalid, token_started, token_ready, hash_started, hash_ready, insert_started, insert_zero, insert_one, insert_unexpected, challenge_ready, provider_started, provider_finished, and failed_at_<allowlisted stage>. Do not log returned rows or raw counts. Logging failures must not affect authentication. Do not treat missing log events as proof of runtime cancellation.

## Isolated test gates
Use synthetic accounts, disposable D1, deny-by-default outbound networking and mocked provider. Exercise zero/one/multiple lookup results, malformed result shape, invalid ID, token generation and hash failures, insert failure/zero/one/unexpected changes, provider failure, disabled/expired tracing, bounded events, logger failure and unchanged public response. Assert no sensitive fixture values appear in emitted events. Run existing login regression and compiled Pages tests. Validate actual hosted behavior only with separately authorized isolated request. Production instrumentation and any real sign-in request require separate approval; no real email or paid upgrades authorized.

## Rollback
Keep flags off; never merge or activate until review and tests pass. If a later approved diagnostic window occurs, disable immediately after evidence and verify deployment. No production changes in this design commit.
