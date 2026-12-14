import {hashToken} from './onboarding.mjs';
import {sendActivationEmail} from './onboarding-mail.mjs';

// Internal only: no public endpoint, no scheduler, no automatic retry.
export async function prepareReplacement(env, send = sendActivationEmail) {
 const db=env.DB, email=env.REPLACEMENT_RECIPIENT;
 if(env.REPLACEMENT_INVITATION_ENABLED!=='true' ||
    env.AUTO_INVITATIONS_ENABLED!=='false' || env.INVITATION_RECOVERY_ENABLED!=='false' ||
    env.ONBOARDING_ENABLED!=='true' || env.ONBOARDING_ORIGIN!=='https://aiprofitengine.ai' ||
    env.ONBOARDING_ALLOWED_APPLICATION_ID!=='18' || !db ||
    typeof email!=='string' || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !env.RESEND_API_KEY || env.RESEND_FROM_EMAIL!=='welcome@aiprofitengine.ai') return {status:'disabled'};
 const claim=crypto.randomUUID();
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 const hash=await hashToken(token), expires=Math.floor(Date.now()/1000)+86400;
 const results=await db.batch([
  db.prepare(`INSERT INTO ape_replacement_invitation_ledger(application_id,claim_id,status)
   SELECT a.application_id,?,'claimed' FROM ape_customer_accounts a
   JOIN ape_businesses b ON b.id=a.application_id
   JOIN ape_invitation_delivery_jobs j ON j.application_id=a.application_id
   WHERE a.application_id=18 AND a.status='invited' AND b.status='approved'
   AND lower(trim(a.email))=lower(?) AND lower(trim(b.contact_email))=lower(?)
   AND j.status='sent' AND j.attempts=2 AND j.last_error_code IS NULL
   AND j.lease_id IS NULL AND j.lease_until IS NULL
   AND EXISTS (SELECT 1 FROM ape_invitation_retry_history h WHERE h.application_id=18 AND h.attempts=1 AND h.status='failed')
   AND NOT EXISTS (SELECT 1 FROM ape_activation_tokens t WHERE t.account_id=a.id AND (t.revoked_at IS NULL OR t.consumed_at IS NOT NULL))
   ON CONFLICT(application_id) DO NOTHING`).bind(claim,email,email),
  db.prepare(`INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at)
   SELECT ?,a.id,? FROM ape_customer_accounts a JOIN ape_replacement_invitation_ledger l
   ON l.application_id=a.application_id WHERE l.application_id=18 AND l.claim_id=? AND l.status='claimed'`).bind(hash,expires,claim)
 ]);
 if(results[0].meta.changes!==1 || results[1].meta.changes!==1) return {status:'blocked'};
 let status='review_required';
 try { if((await send(env,{email,token,expires}))?.sent===true) status='provider_accepted'; } catch {}
 const result=await db.prepare("UPDATE ape_replacement_invitation_ledger SET status=?,finished_at=CURRENT_TIMESTAMP WHERE application_id=18 AND claim_id=? AND status='claimed'").bind(status,claim).run();
 if(result.meta.changes!==1) return {status:'review_required'};
 return {status};
}
