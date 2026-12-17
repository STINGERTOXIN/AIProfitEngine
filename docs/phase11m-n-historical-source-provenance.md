# Phase 11M–N: historical provenance and remaining evidence gates

The owner collected an exact active recovery Worker module fingerprint with a
temporary content-read-only credential, then confirmed the same version and
100% traffic allocation in a second read. The temporary credential was revoked.
This was a point-in-time observation, not a deployment lock; the second read
did not independently establish the deployment ID. No Worker invocation or
production mutation was performed.

## Recovery module provenance

The two main-branch standalone dashboard revisions documented in Phase 11K–L
did not match. We examined the historical source on the open Phase 8C transport
repair PR #44, including all three revisions of the recovery dashboard file on
that branch. Git blob IDs were independently validated against the retrieved
bytes.

The recovery source fingerprint matches the historical
`workers/invitation-recovery-dashboard.mjs` at commit
`b213e0dd4801870784575cae8ccfffcf82783060` **after removing precisely its
one trailing LF byte**. This is a reproducible candidate source-byte match,
not an exact match against the unmodified repository file. The historical
source has 10,702 bytes, LF line endings, and exactly one final LF.
Its unmodified repository SHA-256 is
`fbd4c82fefd921aa20d47ba146620ad165533242ea931307a29e96d83d85a968`.
Production version identifiers and the owner-observed digest are not recorded
here. Do not merge the historical PR to force parity.

The identified historical source quarantines expired processing jobs, gates
delivery on the explicit recovery/onboarding/automatic invitation settings,
requires an explicit attempt limit, checks the allowlisted application and
origin, and treats ambiguous send failures as requiring review. It does **not**
implement the shared issuance claim or the newer optional legacy ledger guard.
Its independent queue lease cannot establish cross-writer exclusivity.
Source identification therefore does not lift any release gate.

## Offline comparison

Use the actual pinned local Git blob bytes and the locally observed digest:

```sh
python3 tests/phase11k-source-collection/match_fingerprint.py \
  --fingerprint OBSERVED_SHA256 --reviewed PINNED_FILE
```

The tool accepts a digest, never a credential. It compares the exact file and
only the narrowly defined one-final-LF removal candidate. The latter is
distinctly labeled review-required and exits nonzero; arbitrary whitespace,
line ending, comment, or code normalization cannot satisfy the exact-file
gate. The tool prints no source or local file path. CI uses synthetic strings
and performs no Cloudflare request.

## Remaining gates

- Independently identify deployed replacement/retry and legacy diagnostic
  source wherever relevant; dashboard flags are insufficient proof.
- Confirm actual active versions, bindings, configured flags, and complete
  issuer coverage, including any dashboard-managed writers. Revalidate
  point-in-time evidence before a production change.
- Compare real issuer implementations with the isolated shared-claim protocol;
  prove disabled-path compatibility and isolated rollback/restoration.
- Do not automatically reactivate failed or ambiguous sends. No authorization
  is granted for a production migration, real email, live AI, safeguards,
  payment activation, expanded pilot access, or spending.
