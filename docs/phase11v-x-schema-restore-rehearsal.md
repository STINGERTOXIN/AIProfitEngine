# Phase 11V–X: disposable additive schema and recovery rehearsal

This is a local SQLite test, not a production migration script. It extracts
the proposed shared-claim table from the existing synthetic Phase 11C
fixture, builds the canonical onboarding/queue and legacy fixture tables,
and populates invented records only. It runs in CI without Cloudflare
credentials or a live database.

The test uses a strict **fixture-only** schema signature, foreign-key check
and integrity check before opening the proposed table. It refuses a missing
legacy table, changed shape, missing queue index, existing incompatible claim
table, disabled foreign-key enforcement or orphaned row. The signature is
deliberately not a production schema verifier: actual business table shape,
constraints, indexes, bindings and D1 support must be reviewed separately.

An additive creation in a local SQLite write transaction preserves every
previous fixture table, index, row and sequence. The test verifies the
proposed claim's uniqueness, source/lease, hash length, state and foreign-key
constraints, injects a failure after DDL and a synthetic row mutation to
confirm rollback, and tests a separate local connection during the migration
lock. This demonstrates only local SQLite behavior; a hosted isolated D1
rehearsal is still required for the actual migration mechanism.

A separately verified local pre-migration copy is restored to another
disposable file. Schema, records, sequence, integrity and foreign-key checks
match the original baseline. The mutated disposable source is not overwritten.
In particular, this does not establish that a production point-in-time
restore is safe after live customer writes or external mail acceptance.
An actual rollback/restore requires an approved quiescence plan, backup
identity/integrity and reconciliation of external side effects. Do not drop
the shared table, reset sent/ambiguous jobs or restore production from this test.

Before any production migration: independently verify actual issuer/source
parity and schema/bindings, review migration SQL separately, test on a disposable
hosted environment, validate a production backup and explicit recovery plan,
then obtain the owner's separate production migration approval. A migration
does not authorize safeguard activation or a live send. No real data, D1
production mutation, email, AI call, payments, pilot expansion or additional
spending occurred.
