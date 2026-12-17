# Phase 11K–L: verified owner-side exact source fingerprint

An owner may run the standalone local Python collector using the individually scoped, time-limited **content read-only** credential approved for the intended Worker. It is not part of production, has no runtime imports, and is not executed against Cloudflare in CI. The collector issues only three GET requests to the Cloudflare management API, not to the Worker itself.

- First management read: confirm the currently active deployment is the independently observed full version UUID at 100% traffic. Cloudflare documents the first deployment as active: https://developers.cloudflare.com/api/workers/deployments/methods/list/
- Second management read: exact Worker version including modules, as documented at https://developers.cloudflare.com/api/workers/versions/methods/get/ . Reject a wrong version, multiple/missing modules, entrypoint mismatch, non-script content or malformed data.
- Third management read: require the same active deployment ID and full traffic allocation. Any split rollout or changed deployment is blocked.

The script prompts locally for the token with hidden input. It does not write the token, source, or API response to disk, does not accept a token as an argument, refuses redirects, and emits only the version ID, module count and digest or static failure code. The owner may revoke the temporary read-only credential after use; do not share the token, raw API response or source in chat or GitHub. Review and authenticate source privately if the hashes do not match. Do not use a Global API Key or write-capable credential.

```sh
python3 tests/phase11k-source-collection/collect.py --account ACCOUNT_ID \
  --worker WORKER_NAME --version FULL_ACTIVE_VERSION_UUID
```

Compare the returned source digest to a reviewed repository revision's exact file bytes. The recovery dashboard bundle has two historical reviewed repository file revisions as of December 17:

| Revision | SHA-256 (exact file bytes) |
|---|---|
| `735929c104f8cad2303f0bf90939e12c900b8559` | `644723aed46cda8d3f9e5b8305a043cd58736649ac39e3ec8d34ecc844fe2e93` |
| `7e498e606fd0b29dd117b02cecb57cf71229f32b` | `0682cbba50722d96c3256b25709d39a1f507faab2c73821efdadb03adf3fa324` |

Both hashes were calculated from the corresponding GitHub blob bytes and checked against their Git blob IDs. These are repository fingerprints, not observations of deployed code. The second commit introduces a disabled-by-default legacy guard; neither fingerprint by itself proves what runtime configuration is active. An unknown fingerprint blocks source parity, not necessarily security: uploaded code may differ in whitespace or packaging. Do not redeploy to force a match.

The collector's tests use mocked responses and mock HTTPS plumbing. No actual management request was performed during development, nor was an API credential created. Active deployment observations before/after are a point-in-time check rather than a lock. A match does not prove every issuer has been identified, runtime configuration parity, or authorization to migrate, activate, send email, use live AI, activate payments, increase pilot scope or incur spending.

## Optional dashboard-prefix collection (Phase 12A–B)

If the dashboard only displays eight hexadecimal characters and its clipboard is
unavailable, use `--version-prefix` instead of `--version`. The first GET must
return a 100% single-version deployment whose syntactically valid **full UUID**
starts with the exact observed prefix. The source request uses that full pinned
UUID, and the last GET must return that same full UUID and deployment ID. A
changed full UUID with the same prefix still blocks. The result labels the
weaker independent prefix evidence explicitly, not an independently verified
full UUID. Prefer the original full-UUID mode when possible.

```sh
python3 tests/phase11k-source-collection/collect.py --account ACCOUNT_ID \
  --worker WORKER_NAME --version-prefix DASHBOARD_PREFIX
```

Keep the read-only credential scoped to the intended individual Worker. The
collector never invokes a Worker, alters a deployment or reads/writes D1.
No credentials, raw source or binding values are printed or saved. Capturing
source fingerprints is not an authorization to deploy or activate delivery.
