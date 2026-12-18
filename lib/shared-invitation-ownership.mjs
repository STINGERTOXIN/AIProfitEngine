// Runtime candidate, intentionally not imported by production entrypoints.
// Activation requires coordinated writer rollout and explicit owner approval.
// No network, credentials, token generation, raw tokens, or automatic retries.
const legacyFree = app => `NOT EXISTS(SELECT 1 FROM ape_replacement_invitation_ledger WHERE application_id=${app})
 AND NOT EXISTS(SELECT 1 FROM ape_replacement_invitation_retry_ledger WHERE application_id=${app})
 AND NOT EXISTS(SELECT 1 FROM ape_invitation_retry_history WHERE application_id=${app})`;
const currentJob = c => `EXISTS(SELECT 1 FROM ape_invitation_delivery_jobs j WHERE j.application_id=${c}.application_id
 AND j.status='processing' AND j.lease_id=${c}.lease_id AND j.lease_until>unixepoch() AND j.attempts=1)`;
const liveRecipient = c => `EXISTS(SELECT 1 FROM ape_businesses b JOIN ape_customer_accounts a ON a.application_id=b.id
 JOIN ape_activation_tokens t ON t.account_id=a.id AND t.token_hash=${c}.token_hash
 WHERE b.id=${c}.application_id AND b.status='approved' AND a.status='invited'
 AND lower(trim(b.contact_email))=lower(trim(a.email)) AND lower(trim(a.email))=lower(trim(?))
 AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND t.expires_at>unixepoch())`;
const validApp = id => Number.isSafeInteger(id) && id>0;
const validEmail = email => typeof email==='string' && email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
const validKey = key => typeof key==='string' && key.length>0 && key.length<=128;
const owner = "EXISTS(SELECT 1 FROM ape_shared_invitation_claims c WHERE c.application_id=? AND c.claim_id=? AND c.state='preparing')";

// Caller must authenticate and enforce its approved rollout/recipient policy before using this API.
// A recovery source MUST own a current first-attempt job lease. Existing historical evidence
// (including retry history) requires review. A direct path may not bypass any existing queue job.
export async function prepareInvitation(db,{app,email,hash,tokenExpires,source,leaseId=null}){
 if(!validApp(app)||!validEmail(email)||typeof hash!=='string'||! /^[a-f0-9]{64}$/.test(hash)||
    !Number.isSafeInteger(tokenExpires)||!['direct','recovery'].includes(source)||
    (source==='direct'?leaseId!==null:!validKey(leaseId)))return null;
 const id=crypto.randomUUID();
 const statements=[
   db.prepare(`INSERT INTO ape_shared_invitation_claims(application_id,claim_id,source,lease_id,token_hash,state,intent_expires)
    SELECT b.id,?,?,?,?,'preparing',unixepoch()+300 FROM ape_businesses b
    WHERE b.id=? AND b.status='approved' AND lower(trim(b.contact_email))=lower(trim(?)) AND ?>unixepoch()
    AND ${legacyFree('b.id')}
    AND NOT EXISTS(SELECT 1 FROM ape_customer_accounts a WHERE a.application_id=b.id AND (a.status!='invited' OR lower(trim(a.email))!=lower(trim(b.contact_email))))
    AND NOT EXISTS(SELECT 1 FROM ape_activation_tokens t JOIN ape_customer_accounts a ON a.id=t.account_id WHERE a.application_id=b.id AND t.revoked_at IS NULL AND t.consumed_at IS NULL AND t.expires_at>unixepoch())
    AND ((?='direct' AND NOT EXISTS(SELECT 1 FROM ape_invitation_delivery_jobs j WHERE j.application_id=b.id))
      OR (?='recovery' AND EXISTS(SELECT 1 FROM ape_invitation_delivery_jobs j WHERE j.application_id=b.id
       AND j.status='processing' AND j.attempts=1 AND j.lease_id=? AND j.lease_until>unixepoch())))
    ON CONFLICT(application_id) DO NOTHING`).bind(id,source,leaseId,hash,app,email,tokenExpires,source,source,leaseId),
   db.prepare("INSERT INTO ape_customer_accounts(application_id,email) SELECT id,contact_email FROM ape_businesses WHERE id=? AND "+owner+" ON CONFLICT(application_id) DO NOTHING").bind(app,app,id),
   db.prepare("UPDATE ape_activation_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE account_id=(SELECT id FROM ape_customer_accounts WHERE application_id=?) AND consumed_at IS NULL AND revoked_at IS NULL AND "+owner).bind(app,app,id),
   db.prepare("INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT ?,id,? FROM ape_customer_accounts WHERE application_id=? AND "+owner).bind(hash,tokenExpires,app,app,id),
   // Constraint violation on invariant failure rolls back the entire batch, not just its final statement.
   db.prepare(`UPDATE ape_shared_invitation_claims AS c SET state=CASE WHEN ${liveRecipient('c')} THEN 'intent' ELSE 'invariant_failure' END
     WHERE c.application_id=? AND c.claim_id=? AND c.state='preparing'`).bind(email,app,id)
 ];
 const results=await db.batch(statements);
 return results[0].meta.changes===1&&results[3].meta.changes===1&&results[4].meta.changes===1?{claimId:id}:null;
}

// Only a successful, unexpired intent-to-sending CAS authorizes a single transport attempt.
// A caller must not replay it after an ambiguous response, and must not send if this throws.
export async function beginTransport(db,{app,claimId,email}){
 if(!validApp(app)||!validKey(claimId)||!validEmail(email))return false;
 const r=await db.prepare(`UPDATE ape_shared_invitation_claims AS c SET state='sending'
   WHERE c.application_id=? AND c.claim_id=? AND c.state='intent' AND c.intent_expires>unixepoch()
   AND ${legacyFree('c.application_id')} AND ${liveRecipient('c')}
   AND ((c.source='direct' AND NOT EXISTS(SELECT 1 FROM ape_invitation_delivery_jobs j WHERE j.application_id=c.application_id))
    OR (c.source='recovery' AND ${currentJob('c')}))`).bind(app,claimId,email).run();
 return r.meta.changes===1;
}

// This records a reported outcome; it never calls a provider. Acceptance is not inbox delivery.
// Late/ambiguous responses are review-only, and a stale lease cannot overwrite a successor job.
export async function finishTransport(db,{app,claimId,outcome}){
 if(!validApp(app)||!validKey(claimId)||!['accepted','unknown'].includes(outcome))return null;
 const results=await db.batch([
   db.prepare(`UPDATE ape_shared_invitation_claims AS c SET state=CASE
     WHEN ?='accepted' AND c.intent_expires>unixepoch() AND ${legacyFree('c.application_id')}
     AND ((c.source='direct' AND NOT EXISTS(SELECT 1 FROM ape_invitation_delivery_jobs j WHERE j.application_id=c.application_id))
       OR (c.source='recovery' AND ${currentJob('c')})) THEN 'accepted'
     ELSE 'review' END, finished_at=CURRENT_TIMESTAMP
     WHERE c.application_id=? AND c.claim_id=? AND c.state='sending' RETURNING state`).bind(outcome,app,claimId),
   db.prepare(`UPDATE ape_invitation_delivery_jobs AS j SET
      status=CASE WHEN EXISTS(SELECT 1 FROM ape_shared_invitation_claims c WHERE c.application_id=j.application_id AND c.claim_id=? AND c.state='accepted') THEN 'sent' ELSE 'failed' END,
      last_error_code=CASE WHEN EXISTS(SELECT 1 FROM ape_shared_invitation_claims c WHERE c.application_id=j.application_id AND c.claim_id=? AND c.state='accepted') THEN NULL ELSE 'shared_delivery_review_required' END,
      lease_id=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP
      WHERE j.application_id=? AND j.status='processing' AND j.lease_until>unixepoch() AND changes()=1
      AND EXISTS(SELECT 1 FROM ape_shared_invitation_claims c WHERE c.application_id=j.application_id AND c.claim_id=? AND c.source='recovery' AND c.lease_id=j.lease_id)`).bind(claimId,claimId,app,claimId)
 ]);
 return results[0].results?.[0]?.state??null;
}

// Quarantine incomplete intent/sending; never delete a claim or invalidate tokens in recovery.
export async function quarantineExpired(db){
 const overdue = "(c.intent_expires<=unixepoch() OR (c.source='recovery' AND NOT "+currentJob('c')+"))";
 const results=await db.batch([
   db.prepare(`UPDATE ape_invitation_delivery_jobs AS j SET status='failed',last_error_code='shared_delivery_review_required',
     lease_id=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP
     WHERE j.status='processing' AND EXISTS(SELECT 1 FROM ape_shared_invitation_claims c
       WHERE c.application_id=j.application_id AND c.source='recovery' AND c.lease_id=j.lease_id
       AND c.state IN ('preparing','intent','sending') AND ${overdue})`),
   db.prepare(`UPDATE ape_shared_invitation_claims AS c SET state='review',finished_at=CURRENT_TIMESTAMP
     WHERE c.state IN ('preparing','intent','sending') AND ${overdue}`)
 ]);
 return results[1].meta.changes;
}
