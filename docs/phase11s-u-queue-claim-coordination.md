# Phase 11S–U: isolated queue admission, lease and late-conflict fences

The existing candidate in tests/phase11c-d1 now includes a test-only
queue admission and first-attempt lease interface. None of these files
are imported by production functions or Workers.

- Queue admission is one conditional SQL insert. It checks approved
  application and matching recipient, absence of shared ownership and
  legacy evidence, account eligibility and absence of a currently usable
  token. It never changes an existing delivery job. In combination with
  the shared direct claim batch, admission and direct ownership exclude
  each other regardless of which coordinated writer commits first.
- A queue lease requires strict opt-in and a canonical string budget
  from 1 to 5, a due clean pending job, and the same eligibility predicates
  at the atomic update. The shared protocol deliberately restricts this
  candidate to first attempts even when the explicit budget is larger.
  A lost/ambiguous lease acknowledgement is not a reason to acquire again.
- Lease/admission do not change accounts or tokens. Token creation and
  intent remain in the existing shared prepare batch, and transport still
  requires a definitive intent-to-sending CAS. Existing failed, sent,
  consumed, expired and ambiguous evidence is not reset automatically.
- A direct claim that receives a simulated accepted response after an
  uncoordinated queue insertion now records review, not accepted. It
  preserves the conflicting queue and token, and the coordinated queue
  interface will not lease that row. It cannot prevent an old writer
  from bypassing the protocol: all deployment writers must be reconciled
  and quiesced before activation.

The new test exercises simultaneous request orderings and duplicates with
two named local Miniflare Workers sharing a synthetic D1 fixture. It
also runs in an optional file-backed SQLite adapter with two connections
for local SQL validation. Neither proves distributed Cloudflare semantics.
The fixture's control routes are test only and must never be deployed.
Missing schema and changed recipient, active token, legacy evidence,
invalid budget, stale lease or past attempts fail closed.

The APIs accept a caller-validated application and recipient and strict
boolean opt-in; they do not implement administrator authentication,
rollout authorization, mail configuration, a provider transport, or
production migration. Integrating all real queue and issuer entry points,
including legacy dashboard-managed Workers, is a separate task. Preserve
the recovery budget compatibility draft and keep deployment/source parity,
coordinated quiescence, backup/restore and no-send staging gates closed.
No production mutation, provider call, real email, live AI, payment,
safeguard activation, pilot expansion, or additional spending is authorized.
