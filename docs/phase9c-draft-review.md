# Phase 9C — customer draft review
## Scope
Add a separately disabled-by-default review capability for the existing single-business pilot. No email delivery, new AI calls, production configuration, or paid services. Preserve generation quotas and the original generated text.

## Data and state
Keep generation state (pending/ready/failed) separate from review state. Add an additive review table keyed by existing draft ID, with tenant and lead consistency enforced, editable subject/body, revision, review status, and timestamps. Existing ready drafts remain untouched until explicitly opened for editing. Do not infer a subject/body split from legacy free-form text; show original and let the customer enter or confirm both fields. New drafts begin unreviewed; approve only a saved revision, reject explicitly, and reset approval on any edit. Record actor account ID and action/revision in an append-only review event table. Update review and event atomically. Reject stale updates instead of overwriting them. No send state or delivery endpoint.

## Authorization and interface
Use the existing customer drafts endpoint and authentication policy rather than broadening Access paths. Require existing login/leads/drafts flags, exact pilot business allowlist, and new CUSTOMER_DRAFT_REVIEW_ENABLED=true for review operations. Recheck active session, approved business, active account, owned lead and ready draft in database operations. Require same-origin mutations, strictly bounded JSON, plain-text fields, and positive integer IDs/revision. Never send revised content to AI; render as text, not HTML. Keep existing GET/POST generation contracts compatible. Show original draft, subject/body, save, copy, approve/reject, review status and useful errors. Approval is internal only; it does not send email or establish consent.

## Test and deployment gates
- Isolated D1 migration and fixtures, including legacy drafts, foreign tenant/draft IDs, expired/revoked sessions, disabled review flag, malformed and oversized input, origin mismatch, stale revisions, and concurrent approval/edit races.
- Verify event atomicity, no changes to original draft or generation quota, and no mail or AI calls during review.
- Restricted preview UI tests for edit/save/refresh, copy, approve/reject, edit-after-approval invalidation, sign-out and unavailable states.
- CI and review before merge; keep production flag absent/false. Separate owner approval for production merge, migration and pilot activation. Rollback disables review only; preserve records and existing draft generation.
