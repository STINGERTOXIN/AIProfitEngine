# Cloudflare verification for Kit and the owner

Use the owner's existing signed-in, read-only management view. Kit records sanitized results. No production access from development. No new credentials, edits, saves, deployments, trigger invocations, workflow runs, message tests, exports or restores. Do not open customer records, reveal secrets or paste screenshots of settings or logs. If access, cost or query scope is uncertain, mark that item unknown and stop that step.

## Evidence already available

| Historical evidence | What must be rechecked |
|---|---|
| [Issue 59](https://github.com/STINGERTOXIN/AIProfitEngine/issues/59), December 15, 2026. One authorized sign-in, synthetic lead, saved draft and session revocation passed. Pages at b693f15 had restricted application and business allowlists, admin auditing on, diagnostics and automatic invitations off. | Current active build, settings and binding parity. Prior mail intermittency remains unexplained. Do not resend. |
| [Replacement fingerprint](phase12c-replacement-source-evidence.md), December 17. One deployed version matched historical retry code despite its file comment. | Current version, traffic, triggers and flags for **every** writer. A filename or branch is insufficient. |
| GitHub Actions reported backup 50084117283, retention review 50095779119 and reconciliation 50144650881 successful on December 17. Recovery 49840791787 succeeded December 16. | Most recent successful verified backup, recovery scope, retention and unresolved incidents. A green build cannot attest to live state. |

## Owner steps

1. Note UTC time and select the correct account. Under **Workers & Pages → aiprofitengine → Deployments**, select the active production deployment, not a preview. Record commit, deployment time, active domain match and whether rollback history exists. Compare to GitHub main at inspection time. Under **Settings**, inspect production branch, compatibility date and fail-open or fail-closed setting. Confirm separate preview bindings and restricted preview access. Capture unknowns when the dashboard shows current settings without version-specific evidence.
2. In **Settings → Bindings** compare the actual D1 resource behind DB across Pages and each invitation Worker. Use private aliases such as primary and diagnostic. Verify BUSINESS_DB separately, customer diagnostic DB isolation and AI binding presence. Under **Variables and Secrets**, record only on/off/absent/unknown for nonsecret switches, equality of intended allowlists and presence of secrets. Never reveal values. Verify the exact string form expected by the code.
3. Under **Workers & Pages** list all related Workers including dashboard-managed copies. For each, open **Deployments → active version**. Record version, traffic percentage, compatibility date and whether reviewed source matches. Check **Settings → Domains & Routes** and **Triggers / Cron Triggers** for scheduled events, queue consumers, routes and service bindings. Include inactive duplicate names. Check Pages direct approval, controlled recovery, scheduled, standalone, replacement and retry separately. Inspect **GitHub Actions** schedules as another possible caller. Do not click Run, Test, Send, Roll back or Edit. Split traffic or missing source is a release blocker.
4. Compare each Worker to existing [owner-side source evidence](phase11k-l-owner-source-collection.md). Use an already verified immutable version and entrypoint only when IDs and allocation still match. Otherwise mark unverified pending an independently approved owner-side read. Do not provision a token in this procedure. Recheck version and traffic at the end. Discard the comparison if they changed during the check.
5. In **Zero Trust → Access → Applications**, inspect policies protecting the administrator dashboard and admin API, including wildcard coverage, policy order and bypass rules. Verify audience and team domain equality privately against the administrator configuration. Record only match or unknown. Check preview restrictions separately. The customer portal uses application sessions. Do not infer protection from a static page. Do not submit a login request.
6. Under **Storage & databases → D1 → selected database**, verify the binding match before any inspection. Prefer existing schema evidence. If authorized, within existing free usage and with a read-only role, use the Console one SELECT at a time below. Do not use a table data browser. Record presence, compatibility and zero/nonzero/unknown only. A missing table is evidence, never an instruction to create one.
7. Review existing backup workflow summaries, verification timestamps and R2 object metadata without opening objects. Confirm both intended databases, checksums, latest restore integrity, retention horizon and any failed or missing runs. Check aggregated Worker errors and unresolved reconciliation incidents without opening request bodies. Do not rerun anything.

### Switches to compare

- Admin and customer controls include ADMIN_SUBSCRIBERS_ENABLED, ADMIN_REVIEW_AUDIT_ENABLED, CUSTOMER_LOGIN_ENABLED, CUSTOMER_LEADS_ENABLED, CUSTOMER_DRAFTS_ENABLED, CUSTOMER_DRAFT_REVIEW_ENABLED. Confirm application and business scope independently. CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED, CUSTOMER_STAGE_TRACE_ENABLED and preview login must be off in production.
- Compare ONBOARDING_ENABLED, ONBOARDING_ORIGIN, ONBOARDING_ALLOWED_APPLICATION_ID, AUTO_INVITATIONS_ENABLED, ADMIN_INVITATION_RECOVERY_ENABLED, INVITATION_RECOVERY_ENABLED, INVITATION_MAX_ATTEMPTS, INVITATION_LEGACY_GUARD_ENABLED, REPLACEMENT_INVITATION_ENABLED and REPLACEMENT_RETRY_ENABLED on each applicable deployment. Check actual source for ignored settings. Absent and false can differ.
- Expect no activation of SHARED_INVITATIONS_ENABLED. Treat SHARED_INVITATION_RECIPIENT as private. Do not supply or change it. Mark unexpected scheduler configuration or any enabled replacement path for investigation.

### Optional read-only metadata and outstanding-work checks

First inspect table, index and trigger names only. For a known table substitute its fixed name in the second SELECT to compare types, keys and nullability. Inspect indexes and foreign keys using the equivalent table-valued SQLite functions if supported. Stop if the console rejects them. Do not query customer columns.

```sql
SELECT type,name,tbl_name FROM sqlite_schema
WHERE tbl_name GLOB 'ape_*' OR tbl_name GLOB 'review_*'
ORDER BY tbl_name,type,name;

SELECT name,type,"notnull",pk FROM pragma_table_info('ape_invitation_delivery_jobs');
SELECT name,"unique" FROM pragma_index_list('ape_invitation_delivery_jobs');
SELECT "table","from","to" FROM pragma_foreign_key_list('ape_invitation_delivery_jobs');
```

Only use each bounded existence check after confirming the named table and column, sufficient read allowance and owner read permission. Even an existence check can scan a table. Skip if those conditions cannot be established.

```sql
SELECT EXISTS(SELECT 1 FROM ape_invitation_delivery_jobs
 WHERE status IN ('pending','processing','failed')) AS needs_review;
SELECT EXISTS(SELECT 1 FROM ape_shared_invitation_claims
 WHERE state IN ('preparing','intent','sending','review')) AS needs_review;
SELECT EXISTS(SELECT 1 FROM ape_replacement_invitation_ledger
 WHERE status IN ('claimed','review_required')) AS needs_review;
SELECT EXISTS(SELECT 1 FROM ape_replacement_invitation_retry_ledger
 WHERE status IN ('claimed','review_required')) AS needs_review;
```

No rows outstanding does not establish permission to send. Prior accepted deliveries, retry history and uncertain provider outcomes still require reconciliation.

## Return privately to Kit

Use one row per writer. Include UTC, role, reviewed version or commit, traffic, source match, trigger present, effective delivery enabled, database alias match, allowlist match, budget valid, unresolved evidence and unknowns. Add separate lines for Access, diagnostic isolation, backups and rollback readiness. Do not include private IDs, recipients, tokens, raw settings, logs or customer content. Keep every unknown as a stop condition.
