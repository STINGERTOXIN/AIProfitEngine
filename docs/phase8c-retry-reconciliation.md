# Phase 8C retry reconciliation (draft)

Scope: application 18 only. Keep all invitation and retry flags false and remove any replacement cron trigger before investigating. Do not reset or delete either ledger, or resend automatically.

Read-only preflight:

```sql
SELECT application_id,status,created_at,finished_at FROM ape_replacement_invitation_retry_ledger WHERE application_id=18;
SELECT COUNT(*) AS total_tokens, COUNT(CASE WHEN revoked_at IS NULL AND consumed_at IS NULL AND expires_at > unixepoch() THEN 1 END) AS valid_tokens, COUNT(CASE WHEN consumed_at IS NOT NULL THEN 1 END) AS consumed_tokens FROM ape_activation_tokens WHERE account_id IN (SELECT id FROM ape_customer_accounts WHERE application_id=18);
```

A `claimed` retry means the external send outcome may be unknown, even if database finalization failed. Never repeat the send. Check Resend's email/activity history for the authorized recipient, sender, subject and attempt time; provider acceptance is not proof of inbox delivery. Do not expose activation URLs or credentials in logs/screenshots. If acceptance is uncertain or a token has been consumed, stop for manual review. Any token revocation or ledger status correction requires a separately authorized, targeted operation after verifying the Worker is stopped and the exact affected rows; preserve all historical records. A rollback of failure cleanup can leave an unrevoked token, so explicitly verify token state. No automatic retry or ledger deletion is authorized.

Before any live test, verify zero retry rows, zero valid or consumed tokens, original ledger review_required, exact recipient match, and all invitation flags disabled. Obtain separate approval for one production invitation. After the attempt disable sending and remove the trigger, then reconcile provider and database status before considering further actions.
