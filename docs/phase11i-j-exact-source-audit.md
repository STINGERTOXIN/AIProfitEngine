# Phase 11I–J: active-version source evidence and offline parity gate

This is an operator evidence aid and isolated test suite, not an implementation or authorization to activate a safeguard. It never invokes a Worker or reads a production database. The reviewed standalone candidate is `workers/invitation-recovery-dashboard.mjs`; do not assume it is deployed.

## Exact-version preconditions

Cloudflare distinguishes an uploaded version from the version serving traffic. During the December 17 review, the live recovery deployment was observed serving a previously uploaded version at 100%; newer ready versions were listed above it. The deployed code was not retrieved or compared. This demonstrates why "latest" is insufficient.

1. In the Cloudflare deployment UI, verify Worker identity, environment and active version ID (full UUID), active traffic allocation, and whether the deployment is split. Stop if the intended single-version observation cannot be established. Record the time, not credentials or bindings.
2. Obtain a private JSON response from the authenticated **GET Worker Version** endpoint with `include=modules` and the full observed active UUID, not a version prefix or `latest`. Official API: https://developers.cloudflare.com/api/workers/versions/methods/get/ . The API documents its individual Worker content-read permission and module content field. Prefer a time-limited, specific-Worker read-only credential under explicit owner authorization. Do not create or broaden access automatically, use a Global API Key, paste a token into chat, or add it to GitHub CI. Use the owner's private terminal and local credential handling, not the Worker URL or editor preview. Never share or commit the raw response; it may contain private code or binding metadata.
3. On a pinned GitHub checkout whose source is already reviewed, use the local verifier below. It compares raw bytes of a single executable module to the reviewed file; it rejects missing modules, extra modules, wrong version IDs, invalid encoding, unsupported content type, and nonmatching entrypoint names. Whitespace or newline differences are mismatches, not semantic conclusions. Do not execute the returned module.
4. Recheck the active deployment afterward. If deployment changed, was split, or the worker identity/source response provenance is uncertain, the audit is incomplete regardless of the digest result.
5. Retain only the sanitized evidence summary, reviewed commit, observation context and outcome in internal documentation. Even a byte match proves only source parity of the single supplied version and reviewed file; it does not establish runtime configuration parity, that all invitation writers were identified, or activation readiness.

## Operator command (offline after export)

```sh
python3 tests/phase11i-source-audit/verify_version.py \
  --version FULL_ACTIVE_UUID \
  --reviewed workers/invitation-recovery-dashboard.mjs \
  --export /private/path/to/exact-version.json
```

Exit 0 = exact byte match; exit 1 = byte mismatch; exit 2 = blocked/incomplete evidence. The output contains only comparison status, valid version ID, module count and SHA-256 digests (or a static error code). It contains no source, binding values, email addresses or API keys. The tool cannot authenticate the supplied JSON or determine whether the version is active; steps 1, 2, and 4 supply independent evidence. A mismatch requires manual review of safely obtained exact-version source; do not publish the export or redeploy to make the hashes match.

CI executes the offline verifier against synthetic fixtures only. No API token or external request is used. This phase does not verify the actual deployed source, hosted D1 behavior, or provider delivery. Production DB migrations, write/deploy actions, actual email, live AI, safeguard activation, payment activation, pilot expansion or additional spending remain separately controlled.
