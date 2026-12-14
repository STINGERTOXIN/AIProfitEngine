# Phase 9E — customer sign-in diagnostics

## Evidence (2026-12-13, Central time)

Phase 9D production release succeeded. An authorized diagnostic sign-in request returned the generic acceptance message; the production D1 rate-limit window advanced, but no new login challenge appeared for account 1/business 18. The latest recorded challenge expiry was 2026-12-13 03:36:36 UTC. The Pages live log stream showed no matching invocation despite indicating connection. The exact failing stage is not yet proven. This is evidence of a pre-delivery issue, not proof of a Resend failure.

## Scope and guardrails

- The additional trace is off unless `CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED` is exactly `true`. No binding, migration, email setting, origin, policy, rate-limit threshold, token lifetime or authorization change.
- Trace entries contain a random per-request correlation ID and fixed stage names only. Never log email, IP, identifier, credentials, token, request body, provider payload, or exception text. Do not expose these events in the public response.
- The existing generic 202 response and asynchronous account lookup/delivery path remain unchanged. No automated retries.
- Tests use synthetic accounts, mocked database operations and a mocked email transport; no external mail.

## Review gates

1. Require successful isolated tests and relevant CI, inspect the diff, and confirm preview remains restricted and no real outbound email is triggered.
2. Do not merge or enable until separately approved. If approved for merge, leave the diagnostics flag absent/false in production, and verify the deployment.
3. Only after separately approved, enable the optional flag for a brief diagnostic window; it can log minimal stages for other normal eligible requests during that window, so disable immediately afterward. Confirm the correct deployed config, live Pages logs and production D1 binding. Do not relax Access, origin checks, rate limiting, or account eligibility.
4. Only with separate approval for one diagnostic request, submit the verified pilot account's sign-in request. Check the stage sequence and read-only database challenge counts; do not inspect token hashes. Confirm whether the provider accepted delivery and whether the user received it. Never create a session manually.
5. Interpret last stage: no trace = verify log routing/config; schedule without background start = investigate execution lifecycle; lookup failure = account query/runtime; challenge failure = issuance/runtime; provider failure or rejection = transport/config/provider. A missing trace is inconclusive. If no logs arrive, stop and investigate observability without additional email. 
6. Disable the flag and verify that the new deployment has diagnostics off. Record only aggregate outcomes. No production enablement, request, or configuration change is part of this PR.
