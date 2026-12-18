# A.P.E. first customer release and rollback checklist

**Decision now — hold.** This is an approval checklist. No step grants operational authority. Record evidence date, reviewer, environment, immutable revision and decision for every gate. An unknown or failed gate stops release.

## Reproduce the isolated build

From the repository root use Node 22.24, Miniflare 3.20250718.2 and Wrangler 3.114.17 with esbuild. No live bindings. Run the browser checks using the [demo instructions](onboarding-demo.md).

```sh
node --test tests/invitation-entrypoints.test.mjs tests/review-erasure.test.mjs tests/paypal-sandbox.test.mjs
candidate=$(node candidates/invitations/stage.mjs)
(
  cd "$candidate" || exit 1
  WRANGLER_SEND_METRICS=false wrangler pages functions build functions --outdir out --compatibility-date 2026-11-08
  esbuild scheduled.mjs --bundle --format=esm --platform=browser --outfile=scheduled/index.mjs
  esbuild standalone.mjs --bundle --format=esm --platform=browser --outfile=standalone/index.mjs
)
```

Scratch output only. Do not deploy it. Staging retains the checkout's actual administrator GET, JWT verifier, request reader and middleware. It substitutes a single-application POST and creates two scheduler alternatives. The candidate suppresses separate decision notices and rejects out-of-scope decisions. It is not a general replacement for ongoing administrator operations. Resolve that scope before any cutover. No existing entrypoint imports these candidates.

## Technical and operational gates

- [ ] Complete [read-only verification](cloudflare-read-only.md). Verify every caller, trigger, version, allowlist, origin, Access policy and DB binding. Resolve the historical recovery budget mismatch. Independent legacy and replacement paths must stay closed. A local flag cannot fence another deployment.
- [ ] Verify administrator identity, same-origin POST, review audit, rate limits, active account and tenant boundaries, activation replay, scoped draft quotas and logout revocation. Rehearse using synthetic data only. Verify production and preview isolation. Disable diagnostics only under separate authority if drift is found.
- [ ] Compare live schema with the reviewed claim, queue and split review designs. Never execute fixture files on production. Require separate reviewed migration, independent backup, checksum, isolated restore and erasure replay. Define recovery time and data loss targets with the owner. Resolve pending, expired and uncertain work without retry.
- [ ] Rehearse fresh split storage with equal row counts, exact revision/actor mapping, foreign keys and transactional writes. Keep legacy data quarantined under an approved disposition plan. Validate retention holds, opt-outs, draft quota continuity and removal across leads, copies, providers and backups. No erasure claim until all required stores are verified.
- [ ] Before any authorized cutover, freeze all writers, confirm queues and provider work drained, record rollback versions and preserve claims. Obtain migration approval separately from deployment and activation. Keep every new path disabled. Confirm trusted scheduler choice, exact cron, application and recipient scope, bounded attempts, suppressed decision notices and blocked HTTP access. No fallback sender. Choose one scheduler only.
- [ ] Require independent post-deployment proof of source, traffic and binding parity before any feature change. Verify the inactive build first. Require explicit owner approval for any live message, AI call, real data, safeguard, expansion, payment or spend. Never infer inbox delivery from acceptance.

## Commercial gates

- [ ] Approve seller identity, currency, tax, terms, privacy, processing agreement, retention, support mailbox and refund authority. Record versioned acceptance and verify rights handling. Keep offers private until approved.
- [ ] Verify [PayPal sandbox design](paypal-sandbox.md) in an independently approved sandbox before billing. Require authenticated events, order reconciliation, tamper and duplicate rejection, refund and dispute handling, entitlement expiry and receipt controls. No subscription by default.
- [ ] Verify one fictional walkthrough before separately approving one named customer. Stop if the customer cannot independently activate, sign in, review, log out or reach support. Record sign-in failures, ambiguous deliveries and support effort without copying personal data.

## Stop and recover

1. Stop on wrong tenant or recipient, competing writer, uncertain send, unverified source, audit mismatch, unexpected charge, failed restore, missing consent or unplanned cost. Record time, affected capability and sanitized evidence. Escalate to the owner. Do not test with another send.
2. Under separately authorized incident control, freeze affected writes, schedulers, checkout and external calls. Keep privacy support, dispute and refund handling available. Restrict compromised sessions. Preserve minimal audit evidence, claims, leases, provider correlations, suppression and erasure receipts.
3. Compare active versions and schema with the last verified safe pair. Roll back only to a compatible disabled build. Never enable a legacy writer or point legacy review code at split storage. If no compatible version exists, keep the affected service unavailable and prepare a forward correction.
4. Do not undo schema changes destructively. If recovery is authorized, restore to quarantine, verify integrity and replay current deletion, suppression, revocation and payment records before serving reads. Reconcile pending jobs and unknown transport manually. Never automatically resend, recharge or reverse a payment.
5. Recheck access denial, isolation, counts, ownership, source and disabled flags. Record incident owner, correction, residual risk and notification obligations. Require explicit sign-off before reopening any affected path.
