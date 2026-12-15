# Phase 9G — controlled diagnostic gate candidate (not activated)
 
At 4851441 all five CI workflows passed, including compiled local Pages observation. Next candidate: independent trace-only D1 binding and atomic expiring one-shot claim. The helper is deliberately not imported by the public route. The SQL fixture is only for a separate disposable diagnostic database, never ape-subscribers.

## Operator and safety requirements
- Explicit separate approval before any production instrumentation, binding, migration, request or email.
- Verify the exact database ID for the dedicated trace binding independently; JS object inequality alone cannot prove database separation.
- Generate a unique short-lived secret, never paste it into chat, source control or URLs. Use an approved operator-controlled header only; verify no header/body capture in any request logging. Clear secret after test.
- Require the exact enable flag and an armed singleton window <=15 minutes; default off. Secret verification happens before touching the trace store. Atomic conditional update prevents two claims.
- The trace sink records only random trace ID, bounded sequence and allowlisted stage label. It queues writes individually, does not expose data or errors to callers, and has a 24-event cap. It does not store account/email/IP/token/SQL/provider details.
- Missing events do not establish cancellation. Storage failure is swallowed; trace writes may affect resource use and need isolated runtime verification.
- This helper is not connected to an HTTP route and does not itself suppress emails. Any future controlled test must have an explicit no-email path or separate authorization for a real email; do not intercept or weaken ordinary production authentication.
- An actual production diagnostic requires a reviewed implementation, tested off/expired/unauthorized paths, unchanged generic public response, and a tested disable/rollback procedure. Do not change live authentication or enable a production trace on the strength of these local tests.

## Next gate
Validate this exact helper against compiled Pages/workerd using a disposable D1 trace binding, synthetic accounts and blocked outbound network. Test concurrent requests and expiry, successful trace persistence after a handler exception, and normal-route isolation. Then prepare an approval-scoped rollout. Delete diagnostic trace rows and retire the dedicated secret after investigation.
