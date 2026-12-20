# Privacy engineering roadmap

All changes are inactive. No customer routes, scheduled operations, credentials or migrations. The processing addendum, business decisions and provider contract reviews remain outside this repository. A passing rehearsal cannot establish production compliance.

## First controlled workspace

| Priority | Capability | Minimum acceptance evidence | Later automation |
|---|---|---|---|
| 1 | Request intake and deadlines | Restricted register with original receipt time, accountable operator, backup and reviewed deadline. Missing deadlines escalate. Holds never reset clocks. | Mailbox integration, assignment, reminders and customer tracking |
| 1 | Identity and business authority | Fresh authenticated session plus independently verified, unexpired mandate for the same tenant. Recheck before release. | Identity vendor or self-service delegation |
| 1 | Tenant export | Inspect an exact scoped copy with another reviewer. Redact and regenerate if necessary. Demonstrate secure handoff, expiry and revocation. | Large exports and self-service portal |
| 1 | Erasure | Map all stores, stop writers, reconcile delivery, remove authorized content and verify remaining exceptions and neighboring tenants. | Scheduled sweeps and provider connectors |
| 1 | Holds and independent review | Confirm current holds at operation time. Missing or conflicting authority blocks the action. Use distinct authenticated staff identities. | Hold administration UI |
| 1 | Restore protection | Keep restored stores offline until deletion replay, independent ledger validation and a separate review succeed. | Continuous restore rehearsals |
| 1 | Security monitoring | Escalate isolation failures, stale recovery, unexplained access and lost acknowledgements. Use restricted case references and aggregate technical signals. | Automatic paging and dashboards |
| 1 | Subprocessor inventory | Verify every provider in actual scope, including locations, retention, deletion, transfer basis and evidence currency. Exclude unverified optional features. | Contract renewal notifications |
| 2 | Evidence collection | Capture commit, UTC, aggregate test result, review reference and outstanding exceptions. | Continuous operational evidence ingestion |
| 1 | Consolidated fictional regression suite | Run at each candidate release. Block failures, missing groups and skipped tests. | Extra platform and browser coverage |

## Reproduce the checks

Run `node tests/privacy-readiness.mjs` from the repository root with Node 22.24. The runner includes earlier Phase 10B–G coverage, session and isolation tests, review erasure and both onboarding schema journeys. It emits aggregate counts only. Use the named test files with Node's test runner locally to diagnose a failure. Do not feed production logs or fixtures into this job.

The in-memory desk assumes trusted intake times, staff authentication and verification records. It creates random case references and flags near deadlines within 24 hours. That threshold is operational, not a determination of the governing deadline. There is no mailbox, scheduler or alert delivery. The restricted preview and second-person release return fictional JSON in memory. Release does not close a case. A released result is never a public link. If a response is lost, reconcile manually.

The prototype supports business workspace copies from the split review schema only. It rejects over 500 rows per category. Subject-specific disclosure, redaction, non-workspace sources, persistent audit evidence and secure transfer need separate verification. The recovery inspector trusts a separately authenticated current checkpoint and a complete post-replay inventory. It checks the ledger digest and rejects missing stores, wrong versions and reappearing subject keys. It never restores data, approves a release or supersedes the authenticated replay tests.
