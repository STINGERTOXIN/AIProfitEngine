# Phase 9F — isolate sign-in challenge creation

## Production observations (2026-12-14, Central time)
- One separately authorized sign-in request returned the generic acceptance message; operator reported no email received.
- Production D1 read-only evidence: account 1/business 18 was active/approved, with exactly one eligible account matching its stored email. Challenge count 27; latest expiry 2026-12-13 03:36:36 UTC, unchanged from prior observation.
- Rate limit window 2026-12-14 14:15 UTC had three buckets with a maximum of one attempt, consistent with a request passing all three rate limits.
- The live Pages stream indicated a WebSocket connection, but captured no corresponding invocation. This does not prove which runtime stage failed.
- Temporary diagnostics were restored to false and the approved commit redeployed successfully. No additional email, migrations or paid upgrades.

## Isolated regression
Actual handler and SQL migrations, in-memory Node SQLite with D1-shaped adapter, minimal synthetic applications, synthetic email, stubbed fetch. The tests cover eligible, case-insensitive, unknown, disabled, unapproved, ambiguous accounts and email rate limiting. All seven passed on local Node 24. This validates the SQL logic under SQLite and generic response semantics but does not establish actual Cloudflare Pages/workerd lifecycle or production data equivalence.

## Next gates
1. Verify input-to-stored-email match using a read-only boolean comparison, not by disclosing account data or inspecting rate-limit secrets.
2. Validate log routing with a non-email-producing isolated request, not another production sign-in.
3. Reproduce request and asynchronous execution in isolated Cloudflare-compatible runtime using disposable database and no real email transport; verify post-response task completion and real D1 result types.
4. Only consider a fix after reproducing the failing stage. Keep generic response, rate limits, authorization and account isolation intact. No authentication bypass, token inspection, real email, production deployment or migrations as part of this PR.
