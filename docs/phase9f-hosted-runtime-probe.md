# Phase 9F hosted runtime isolation checkpoint — 2026-12-14

## Evidence collected (read-only production D1)

- Account 1 is active, business 18 approved, exactly one eligible account.
- Stored customer address matches the intended test recipient.
- December 14 14:15 UTC window: three rate-limit buckets, highest attempts 1.
- Challenge count remained 27; newest expiration December 13 03:36:36 UTC.
- Challenge table definition matches the migration (64-character token hash primary key; account FK; expiry; nullable consumed/revoked timestamps). No trigger was returned for the table.
- The seven SQLite, two isolated workerd/D1, and one compiled Pages bundle regression tests passed on the previous draft head 8cce1fa. Those tests do not establish that the hosted background operation completed.
- Production sign-in diagnostics remain disabled. No further customer email or production mutation is authorized.

## Proposed independent hosted test (not deployed or enabled)

The prepared module at tests/cloudflare/phase9f-hosted-probe.mjs is a test-only starting point, not a route in the APE Pages project. Use a new, separate disposable Pages project named ape-phase9f-hosted-probe with no production domain or production bindings. Before provisioning, obtain approval for the isolated project, isolated D1, temporary operator-only Access protection and one no-mail request. Use free-tier resources only; stop if a paid plan is required. Do not change the existing APE Access policy or production Pages settings.

1. Create an empty test D1, bind it only under PHASE9F_PROBE_DB; apply the same onboarding, challenge/session and login-rate-limit migrations used by the existing isolated regression suite. Seed exactly one approved synthetic business and one active customer (phase9f-probe@example.invalid); no copied real data. Run the same SQLite and workerd assertions before deployment.
2. On this disposable D1 only, create and arm a single-use guard:
   ```sql
   CREATE TABLE ape_phase9f_probe_guard (
     id INTEGER PRIMARY KEY CHECK(id=1), purpose TEXT NOT NULL,
     state TEXT NOT NULL CHECK(state IN ('armed','claimed')), claimed_at TEXT
   );
   INSERT INTO ape_phase9f_probe_guard(id,purpose,state)
   VALUES(1,'isolated-phase9f-no-mail','armed');
   ```
3. Package the module and its actual APE handler dependency as a Pages Function in the independent project, preserving relative imports during bundling. Review generated bundle and test guard rejection (wrong host, wrong secret, absent flag, absent sentinel, repeat request, production DB or mail credentials present) on local workerd before uploading. Do not insert it into APE's existing functions directory. Ensure every deployment URL is operator-only or rejects the request. Only exact host ape-phase9f-hosted-probe.pages.dev can execute. Set a random 64-lowercase-hex PHASE9F_PROBE_SECRET as an encrypted secret; never log it. Keep the enable flag off until the final single request. Use a service-authenticated operator session if available; do not send an Access email without separate approval.
4. Confirm there are no RESEND_API_KEY or RESEND_FROM_EMAIL settings and no DB binding. Enable PHASE9F_PROBE_ENABLED on the disposable project only and issue one authenticated POST. No user email input; the handler receives only the fixed .invalid synthetic email and test database. The public handler's ordinary origin checks are exercised using an in-memory Request, not a network call to production. The actual Pages waitUntil callback is passed through.
5. Record the HTTP status, guard state and test-only D1 aggregate counts without selecting any token hashes:
   ```sql
   SELECT state, claimed_at FROM ape_phase9f_probe_guard WHERE id=1;
   SELECT COUNT(*) AS challenge_count FROM ape_customer_login_challenges;
   SELECT COUNT(*) AS bucket_count, MAX(attempts) AS highest_attempts FROM ape_login_rate_limits;
   ```
   Expected: HTTP 202, guard claimed, three rate-limit buckets, then one challenge. No mail is possible because the handler env omits both Resend fields. If the challenge remains zero after the bounded observation window, compare trace output with the isolated CI harness and investigate hosted background lifecycle. If one is issued, the production failure is not reproduced and the next focus is production runtime/configuration differences. This experiment does not prove actual email delivery.
6. Disable the test project flag immediately after the request; do not rearm. Preserve aggregate evidence in the draft PR; remove temporary project, secret and database after review. Never merge a diagnostic route into production.

This is a proposed diagnostic and requires local guard tests and explicit provisioning approval before deployment.
