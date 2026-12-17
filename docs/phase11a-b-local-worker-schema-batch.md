# Phase 11A–B: local worker schema batch prototype

A test-only candidate translates the Phase 10Y–Z SQLite transaction to D1 batch statements and uses two separately named local Miniflare worker configurations with the same disposable database ID. Binding parity is verified by reading initial data across workers. Ownership, intent, account mutation, token revoke/insert and final state are in one batch. The temporary preparing marker must not commit independently; a replay of a finalized nonce cannot authorize another token mutation.

Acceptance checks: parallel competing requests, one usable token, same-nonce replay, constraint rollback preserving existing token, independent retry and applications, recipient and status gates, legacy evidence, repeated expiry quarantine, missing schema. No transport or credentials are involved.

These fixtures are models, not production implementation or migrations. The legacy evidence table and claim protocol are proposed; the existing onboarding schema files are used locally. Named local workers share the same local runtime; this does not prove distributed Cloudflare behavior, actual deployed legacy schema parity, job lease integration or provider guarantees. The model does not support automatic reclaim after ambiguous intent. A real implementation must cover every writer and verify all actual bindings before proposing activation.

No production migrations, real mail, live AI, safeguard or payment activation, pilot expansion, or incremental spending.
