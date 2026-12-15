# Phase 9H: reserved probe gate outcome observability

The single authorized Phase 9G production probe returned the generic HTTP 202, but the dedicated gate remained unclaimed and no stage rows appeared. The recorded challenge count was unchanged. This does not establish the precise failure or independently verify mail-provider activity. The gate was expired and both diagnostic flags were restored to false. Do not automatically repeat the request.

This draft adds a single fixed outcome label on the already rate-limited, enabled, reserved-header path. The ordinary login path and disabled probe path do not emit the new label. No new public response, schema, bindings, mail behavior or diagnostic activation is introduced.

| Outcome | Meaning |
| --- | --- |
| binding_unavailable | Dedicated binding or waitUntil unavailable, or binding is identical to the main DB object |
| configured_secret_invalid | Configured secret is missing or not the required format |
| probe_header_invalid | Presented secret is not the required format |
| secret_mismatch | HMAC comparison failed |
| secret_verification_error | Secret verification threw |
| gate_not_claimed | Atomic update returned no qualifying gate |
| gate_result_invalid | Returned expiry was invalid |
| gate_store_error | Gate claim operation threw |
| configuration_error | Other configuration access failed |
| claimed | Gate was successfully claimed |

Only the fixed label is emitted by the new application log. Never log request inputs, secrets, exception contents, customer identifiers or trace IDs. Use restricted observability access. Logging availability and sampling in the deployed environment remain separate concerns.

Release gate: require review and passing CI; keep CUSTOMER_STAGE_TRACE_ENABLED and CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED false in production. No live probe, gate arming, existing database migration, mail or upgrade is authorized by this change. Any additional live diagnostic requires separate explicit approval, scoped to business 18/account 1, with an immediate disable/disarm plan. Verify that fixed-label observation is available before considering any additional live probe. Review retirement of the temporary secret after diagnostics are complete.
