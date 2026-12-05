# Controlled replacement activation invitation (draft)

Production baseline verified December 3, 2026 CST: application 18 invited, original delivery sent with two attempts, one archived failure, three revoked tokens and zero valid tokens. The original job must remain sent with attempts=2. The old Worker remains disabled. Do not reuse its queue.

Design: a separate internal one-shot Worker with a dedicated D1 ledger keyed by application ID, explicit authorization flag and recipient configured as a secret. No public trigger, no automatic retry, no token or recipient logging. An atomic D1 batch must claim the ledger and insert only a hashed replacement token; only the invocation owning the new claim may send. Require approved application, invited account, matching authorized recipient, original successful job and archived failure, no consumed tokens and no unrevoked tokens. Existing invitation issuance paths must remain disabled throughout the test.

The ledger is independent of the original delivery job and retry history. A claimed or ambiguous record is terminal for automatic processing; never delete or reset it to send again. Record provider acceptance separately from inbox delivery. Reconcile a crash or ambiguous provider response manually, without resending. Never copy a raw token into a console, chat, logs or screenshot.

Before production: implement and test the ledger migration, atomic claim, concurrent duplicate rejection, wrong recipient, missing baseline, revoked/consumed token conditions, provider failure and interrupted send, and original history preservation on isolated D1. Verify the actual deployed Worker and all configuration gates, and verify customer activation route and session security separately. Review and reconcile PR #44 with main. Obtain explicit approval for migration and actual send after test evidence. Preparation approval is not deployment approval.

After one send, disable the new Worker; verify ledger and original job, inbox receipt, activation, replay rejection, customer login and logout. If delivery fails or is ambiguous, stop and investigate without another automatic attempt.
