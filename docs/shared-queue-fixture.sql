-- Disposable D1 rehearsal only. Never backfill pre-existing jobs.
ALTER TABLE ape_invitation_delivery_jobs ADD COLUMN shared_recipient_hash TEXT
 CHECK(shared_recipient_hash IS NULL OR length(shared_recipient_hash)=64);
