# Phase 11Q–R: isolated recovery budget compatibility candidate

This candidate restores the explicit, canonical 1–5 invitation attempt budget
from the identified historical recovery source. The outer scheduled gate and
inner delivery loop both fail closed; the same checked budget bounds claims
and retries. The recovery-only quarantine path is retained. No change is made
to the optional legacy ledger guard, mail transport or shared-claim protocol.

The Phase 11O–P characterization tests are converted to target-behavior
regressions. Missing, malformed, numeric, zero, excessive, noncanonical,
whitespace-padded and exhausted budgets cannot authorize a mock delivery.
A valid lower limit permits only an eligible synthetic attempt, with
ambiguous outcomes quarantined. Existing enabled-delivery fixture tests
explicitly declare their synthetic budget. No real transport is invoked.
The existing tests documenting the cross-writer guard gap are retained; this
candidate does not address that gap.

This is a draft repository candidate only. It is not a deployment, approval to
activate any safeguard, or proof of parity with other deployed writers. The
historical transport diagnostics and redirect handling still differ, the other
deployed issuer source remains unverified, and the shared claim protocol is
not integrated into this file. Preserve the current production Worker until
all release gates are met and new production changes are explicitly approved.
