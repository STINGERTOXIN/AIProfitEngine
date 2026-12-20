# A.P.E. development handover for Kit

## Decision

Hold enrollment and charges. The next useful owner input is a sanitized inventory of live invitation writers, followed by decisions on the data policy and founding offer. Keep issue [#59](https://github.com/STINGERTOXIN/AIProfitEngine/issues/59) open. No production credentials, contact data, identifiers for customers, or raw logs belong in this report.

## Privacy engineering

The [ten-item roadmap](privacy-engineering-roadmap.md) prioritizes verified manual operations for one workspace and defers automatic external actions. The isolated intake register, session and mandate checks, reviewed export and recovery inspection passed the consolidated 32-test run on Node 22.24. The provider and policy review remains private. Live evidence, actual secure delivery, cross-store erasure and owner approval remain outstanding. See the [review record](https://github.com/STINGERTOXIN/AIProfitEngine/pulls?q=is%3Apr+head%3Aape%2Fprivacy-readiness) for CI status.

## Commercial preparation during owner verification

[Follow-up review](https://github.com/STINGERTOXIN/AIProfitEngine/pulls?q=is%3Apr+head%3Aape%2Foffline-commercial-prep) adds a [disposable payment ledger](paypal-sandbox.md) and an [offline first-session guide](onboarding-demo.md). Local validation passed 76 Node checks plus 3 offline Chromium journeys and three D1 programs. No live transaction, production entitlement or portal change. The guide fills a fictional example only on request. It preserves entered values and explains that draft approval never sends email.

The owner review materials remain separate from this public repository. Confirm the processing addendum, rights request handling, commercial assumptions and support capacity before use. No new production verification is claimed. Keep the [Cloudflare inspection](cloudflare-read-only.md) in progress until the owner supplies current evidence.

## Isolated release rehearsal after PR #104

Branch `ape/isolated-release-rehearsal` builds an isolated Pages handler and two alternative cron Workers. The production entrypoints remain unchanged. See the [review record](https://github.com/STINGERTOXIN/AIProfitEngine/pulls?q=is%3Apr+head%3Aape%2Fisolated-release-rehearsal) for the exact GitHub status. No production migration, provider connection or customer activation was performed.

| Deliverable | Evidence | Boundary |
|---|---|---|
| [Invitation integration](release-and-rollback.md) | Candidate builds succeeded. Signed synthetic admin approval, first recovery, two competing schedulers, lost response, mailbox change, schema failure and rollback exercised on local D1. | Existing admin GET and authentication reused. Candidate POST is restricted to one business. Decision notices suppressed. No live writer verification. |
| [Erasure and audit](privacy-readiness.md) | Split-store read/write and erasure passed in SQLite and disposable D1. Immutable event metadata and quota rows survived. Stale edits denied. | Requires migration design, verified holds, rights handling across stores and retirement of historical copies before production. |
| [Chromium](onboarding-demo.md) | Real client scripts and handlers passed activation, login, lead creation, draft review across reload, logout and cookie clearing. | Synthetic in-memory data, seeded approval and intercepted network. No live deliverability or hosted browser proof. |
| [PayPal](paypal-sandbox.md) | Offline order construction, capture matching and rejection cases passed. | No signature verification service, sandbox transaction, recurring agreement or entitlement activation. |
| Owner review | Revised offer, privacy notice, retention schedule, customer terms and refund policy prepared separately from this public repository. | Unpublished drafts awaiting seller, jurisdiction, tax, legal and operational review. |

Local Node 22 run passed 144 tests including Chromium, plus 10 Python tests, three Miniflare programs and a two-connection SQLite rehearsal. The automated PR workflow includes the staged handler and D1 checks. Chromium is an explicit local check. The [Cloudflare inspection sheet](cloudflare-read-only.md) separates prior evidence from the current owner check. [Release and rollback gates](release-and-rollback.md) remain closed pending those checks and independent approvals.

## Prior work and evidence

- [PR #103](https://github.com/STINGERTOXIN/AIProfitEngine/pull/103) reviewed at f71007c649224900ced5c1646c099852a346f41b against 17dcf4531b035d4f593984f9d51f26f6864334ff. Only test and workflow additions. All 27 reported checks passed. No separate commit statuses. GitHub denied reading the rule list. Normal SHA-pinned merge succeeded at 46e6ee3d442d946448793971b44ac6ac38883383. Four post-merge build and deployment checks passed.
- [PR #104](https://github.com/STINGERTOXIN/AIProfitEngine/pull/104) merged at c2828d7959d411d31c433340d4c2db61bb360f38 after 27 reported checks passed. This bundle bundles the inactive dispatch boundary, queue protection, retention review, erasure dependency inventory, offline onboarding and one-term payment model. Four post-merge checks passed. No production entrypoint, public page, active binding or migration changes.
- Node 22.24 local checks passed. 49 admin, privacy, demo and payment tests, 14 schema and service tests and 71 additional Phase 8, 9 and 12 regressions. Three disposable Miniflare D1 programs covered claim ownership, fault injection and queue coordination. A separate two-connection SQLite queue rehearsal also passed. These results cover local code only.
- [Demo instructions](onboarding-demo.md), [privacy review](privacy-readiness.md) and [offer and billing design](founding-pilot.md). The offer assumes USD 39 prepaid for one 30-day term and no renewal. Validate the currency, support cost, taxes and refund policy first.

## Invitation integration contract

`lib/shared-invitation-dispatch.mjs` is internal and unreferenced by production. Wire only after separate review. Direct approval uses direct, queue admission uses enqueue, and first-attempt recovery uses controlled, scheduled or standalone. All other actions including replacement and retry are denied. Never invoke an older sender on a blocked or ambiguous result. Keep [#91](https://github.com/STINGERTOXIN/AIProfitEngine/pull/91) separate. Its explicit 1–5 attempt setting is recognized by the candidate but never grants an automatic second attempt.

Require a trusted adapter for each caller. Derive action from the entrypoint and application from authorized server state. Verify administrator JWT, POST and origin for administrative calls or trusted scheduler provenance for cron. Pass the actual request origin. Supply an authorization callback scoped to operation, actor, application and reviewed recipient. Require configured provider and sender before admission. Transport must issue at most one request with redirects refused and a deadline. Only definitive provider acceptance returns sent true. Do not record raw tokens or recipients. Neither flags nor a client boolean authenticate a caller.

Require explicit shared opt-in, canonical allowed application, existing onboarding and invitation policy, recovery policy where applicable, and explicit negative replacement flags. The local gates cannot disable other deployments. The disposable [queue fixture](shared-queue-fixture.sql) adds a nullable digest of application and exact recipient to the synthetic queue. This is pseudonymous data subject to retention review. Old pending jobs remain ineligible. Do not backfill. Reconcile changed addresses, old jobs, orphaned processing leases and ambiguous claims manually. Quarantine stale claims while preserving ownership and tokens. Provider acceptance never proves inbox delivery.

## Ordered launch gates and stop conditions

1. **Owner-operated inventory.** For direct, controlled, scheduled, dashboard recovery, replacement and retry, record deployed version and source fingerprint, traffic allocation, schedule, binding parity, effective enablement, queue budget and unresolved delivery counts. Keep secrets and recipient information outside development. Verify current Access protection, account allowlist, diagnostics off, session revocation and rate limits. Unknown writers block rollout.
2. **Engineering review.** Compare actual schema, indexes, constraints and legacy rows with fixtures. Prepare separately reviewed additive changes for shared claims and queue digest. Verify recent backup, isolated restore, deletion replay and integrity. Rehearse actual authorized adapters against disposable D1. Current local workers use injected policy and transport. They cannot prove global exclusion or live delivery.
3. **Separate owner decisions.** Approve any migration independently of activation. Establish a maintenance window, stop all old writers, drain and reconcile pending sends, then verify source, bindings, schema and policy before any approved rollout. On uncertainty, stop dispatch, preserve claims, tokens and queues, investigate without resending. Never roll back to an enabled bypass. No operator actions are authorized by this document.
4. **Real-data gate.** Approve processor terms and retention by class, verified rights handling, audit-content separation, suppression and quota preservation, erasure and restore replay. Until then keep demonstrations fictional. A cross-tenant read, incorrect deletion or missing restore evidence stops the pilot.
5. **Commercial gate.** Review scope, pricing and support with Kit. Validate sandbox settlement, signed events, identity matching, refund and expiry before accepting funds. Require separate owner approvals for pilot expansion, real data, each real mail operation, live AI, spending, safeguards and payment activation. Demonstrate sign-in, private lead access, review without sending and logout with one approved customer before any expansion.
