# Phase 10I: hosted D1 recovery rehearsal

Status: proposed, not executed. No remote resources authorized by this document.

## Preconditions
- Separate owner approval for disposable hosted D1 resources and synthetic writes only; confirm free-tier capacity.
- Verify exact account and disposable database IDs independently; deny production and existing pilot database IDs. Never use production backups or credentials in the rehearsal.
- Use a separate synthetic source and restore target. No email, AI or public worker routes.

## Acceptance gates
1. Seed two fictional tenants with overlapping record IDs and a synthetic deletion ledger. Record expected rows and counts.
2. Export synthetic source and authenticate manifest with an ephemeral rehearsal key. Independently retain expected checkpoint and digest.
3. Restore only to disposable target; reject tampered manifests, stale checkpoints and mixed tenant records before writes.
4. Verify D1 batch rollback on duplicate insert and confirm target unchanged on failure. Verify deletion filtering and other tenant unchanged after success.
5. Exercise competing recovery attempts and ledger updates; require stale attempt rejection or fail closed. Do not claim distributed safety from local tests.
6. Record sanitized evidence, resource IDs, outcomes and usage. Stop on unexpected binding, quota risk or mismatch. Obtain separate approval for resource cleanup.

## Remaining production blockers
Production key custody, complete durable deletion ledger, canonical encoding, anti-rollback state, actual backup workflow integration, recovery authorization and privacy policy review. Passing rehearsal is not production activation approval.
