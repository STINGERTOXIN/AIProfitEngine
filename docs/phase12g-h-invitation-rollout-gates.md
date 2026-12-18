# Phase 12G–H: invitation rollout and pilot acceptance gates

Status: proposed, not authorization to deploy. No production commands in this document.

## Evidence and remaining gaps

- PR 95 records the exact historical replacement retry source fingerprint.
- PR 96 characterizes the historical writer, including shared-claim bypass and ambiguous delivery token revocation.
- PR 97 tests an isolated candidate that blocks existing shared ownership and preserves tokens on unknown transport.
- PR 98 tests post-claim eligibility revalidation. Its no-op ledger update is not a durable one-time send transition; it does not make the database and provider atomic.
- Local SQLite and Miniflare evidence does not prove distributed production behavior.

## Required implementation and release sequence

1. Inventory direct approval, controlled recovery, scheduled recovery, standalone dashboard recovery, replacement and replacement retry writers. Pin active deployment versions, bindings and reviewed source for each. Unidentified writers block release.
2. Consolidate a deployable shared ownership module, with an explicit durable intent-to-sending transition and no send after an ambiguous authorization acknowledgment. Keep replacement/retry disabled until they participate in the same protocol; historical evidence requires operator review, not automatic replacement.
3. Test the actual deployable entrypoints against a disposable D1 database, including concurrent independent invocations, missing schema, stale leases, changed recipient, lost database acknowledgment and provider uncertainty. Preserve tokens on unknown outcomes. Never infer inbox delivery from provider acceptance.
4. Prepare reviewed additive schema and backup/restore evidence. Obtain explicit owner approval before production migration. No migration or feature activation is authorized by this document.
5. Obtain separate owner approval for coordinated production rollout. Establish a maintenance boundary that prevents every old writer from sending; verify no in-flight ownership or ambiguous transport remains. Do not enable any writer until source/binding parity and schema checks pass. If any writer cannot be verified, remain closed.
6. Rollback must preserve ownership evidence and tokens; never roll back to an enabled writer that ignores ownership. Reconcile ambiguous sends manually without automatic retry.
7. Obtain separate approval for one real pilot invitation and any live AI call. Verify activation, session isolation, draft review, and operator support workflow before expanding the pilot.

## Commercial acceptance

Prepare a clearly scoped pilot offer, transparent pricing, cancellation/refund terms, privacy notice, and manual support process. No payment activation, pilot expansion, additional spending, real email, live AI call, or safeguard activation without explicit approval. Technical test completion alone is not commercial readiness.

## Stop conditions

Unknown active source, incompatible schema, missing writer fence, unverified backup, ambiguous in-flight delivery, tenant isolation failure, or inability to keep legacy writers disabled. Stop and record evidence rather than retrying transport.
