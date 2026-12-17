# Phase 10Q — Shared invitation claim design (proposal only)

Phase 10P demonstrates a simulated independent legacy writer inserting evidence after the recovery claim. The test intentionally passes when the gap is reproduced. It is not evidence of a deployed race or a fix.

## Required invariant

All invitation issuers for an application must acquire the same durable, exclusive authorization before changing tokens or attempting transport. A second read immediately before fetch is insufficient: another writer can intervene after that read. A lease alone cannot fence an already-started external request.

## Proposed protocol

- Inventory every issuer, including legacy replacement, retry, automatic approval and scheduled recovery, and verify deployed versions before rollout.
- Design a shared per-application claim with unique ownership, a generation/claim identifier and durable terminal outcomes. Acquisition and legacy evidence checks must be atomic in D1.
- Require ownership in the same transaction as account/token mutations. No token revocation or issuance on conflict.
- Persist intent before transport; never reclaim ambiguous transport intent automatically. A crash after provider acceptance but before recording acceptance requires manual review, not another send.
- Existing legacy evidence must block new claims until reconciled. Missing schema, mismatched recipient, expired ownership or incompatible writer versions must fail closed.
- Provider idempotency, if supported and verified, is supplementary; do not assume exactly-once delivery.
- Do not activate a new guard while any writer can bypass the shared protocol. Quiesce all issuers and verify configuration before any separately approved rollout.

## Acceptance gates

Use synthetic data and mocked transport only. Test both writer orders, simultaneous acquisition, stale ownership, conflict before token mutation, crash before and after transport, missing schema, repeated recovery, unrelated application isolation and unchanged disabled behavior. Then validate independent workers against disposable D1 before proposing production changes. A single in-memory adapter cannot establish deployed concurrency semantics.

## Scope

This document does not implement the protocol, change runtime behavior, create a migration, activate safeguards, send mail, call AI or authorize a deployment. Schema and rollout decisions remain proposals.
