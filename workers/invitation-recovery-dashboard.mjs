// Production dashboard bundle. Derived from the Phase 8B libraries.
// Deploy disabled first. No credentials belong in source code.
// Internal primitives only. No public route or session issuance.
async function hashToken(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
}
async function issueInvitation(db, applicationId, expectedEmail = null) {
  if (!Number.isSafeInteger(applicationId) || applicationId < 1) throw new Error('Invalid application');
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,'0')).join('');
  const hash = await hashToken(token);
  const expires = Math.floor(Date.now()/1000)+86400;
  const results = await db.batch([
    db.prepare("INSERT INTO ape_customer_accounts(application_id,email) SELECT id,contact_email FROM ape_businesses WHERE id=? AND status='approved' AND (? IS NULL OR lower(trim(contact_email))=lower(trim(?))) ON CONFLICT(application_id) DO NOTHING").bind(applicationId,expectedEmail,expectedEmail),
    db.prepare("UPDATE ape_activation_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE consumed_at IS NULL AND revoked_at IS NULL AND account_id IN (SELECT a.id FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id WHERE a.application_id=? AND a.status='invited' AND b.status='approved' AND lower(trim(a.email))=lower(trim(b.contact_email)) AND (? IS NULL OR lower(trim(a.email))=lower(trim(?))))").bind(applicationId,expectedEmail,expectedEmail),
    db.prepare("INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT ?,a.id,? FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id WHERE a.application_id=? AND a.status='invited' AND b.status='approved' AND lower(trim(a.email))=lower(trim(b.contact_email)) AND (? IS NULL OR lower(trim(a.email))=lower(trim(?)))").bind(hash,expires,applicationId,expectedEmail,expectedEmail)
  ]);
  if (results[2].meta.changes !== 1) return null;
  return {token, expires};
}
async function activateInvitation(db, token) {
  const hash = await hashToken(token);
  if (!hash) return false;
  const results = await db.batch([
    db.prepare("UPDATE ape_customer_accounts SET status='active',activated_at=CURRENT_TIMESTAMP WHERE status='invited' AND id IN (SELECT t.account_id FROM ape_activation_tokens t JOIN ape_customer_accounts a ON a.id=t.account_id JOIN ape_businesses b ON b.id=a.application_id WHERE t.token_hash=? AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND t.expires_at>unixepoch() AND b.status='approved')").bind(hash),
    db.prepare("UPDATE ape_activation_tokens SET consumed_at=CURRENT_TIMESTAMP WHERE token_hash=? AND changes()=1 AND consumed_at IS NULL AND revoked_at IS NULL").bind(hash)
  ]);
  return results[0].meta.changes === 1 && results[1].meta.changes === 1;
}

// Internal transport; caller must authorize invitation issuance and recipient.
async function sendActivationEmail(env, {email, token, expires}) {
  if (env.ONBOARDING_ENABLED !== 'true') return {sent:false, reason:'disabled'};
  const origin = String(env.ONBOARDING_ORIGIN || '');
  if (origin !== 'https://aiprofitengine.ai') return {sent:false, reason:'invalid_origin'};
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
      !Number.isSafeInteger(expires) || expires <= Math.floor(Date.now()/1000)) return {sent:false, reason:'invalid_invitation'};
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) return {sent:false, reason:'not_configured'};
  const url = origin + '/activate#token=' + token;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:env.RESEND_FROM_EMAIL,to:[email],subject:'AI Profit Engine — Activate your pilot account',text:'Your pilot application has been approved. To activate your account, open '+url+' and confirm activation before the invitation expires. This invitation does not start a paid service. If you did not request this, ignore this email.'})
    });
    if (!response.ok) return {sent:false, reason:'provider_rejected'};
    return {sent:true};
  } catch { return {sent:false, reason:'transport_failure'}; }
}

// Caller must already have authenticated administrator authorization.
async function inviteApprovedCustomer(env, applicationId, requestOrigin) {
 if(env.ONBOARDING_ENABLED!=='true'||env.AUTO_INVITATIONS_ENABLED!=='true') return {sent:false,reason:'disabled'};
 // Controlled rollout: fail closed unless a single canonical application ID is configured.
 const allowed=env.ONBOARDING_ALLOWED_APPLICATION_ID;
 if(typeof allowed!=='string'||! /^[1-9][0-9]*$/.test(allowed)||!Number.isSafeInteger(Number(allowed))||String(applicationId)!==allowed) return {sent:false,reason:'application_blocked'};
 // Preview deployments must not issue real customer invitations.
 if(requestOrigin!=='https://aiprofitengine.ai'||env.ONBOARDING_ORIGIN!==requestOrigin||!env.DB) return {sent:false,reason:'environment_blocked'};
 try {
  const applicant=await env.DB.prepare("SELECT contact_email FROM ape_businesses WHERE id=? AND status='approved'").bind(applicationId).first();
  if(!applicant||typeof applicant.contact_email!=='string'||applicant.contact_email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicant.contact_email)) return {sent:false,reason:'invalid_applicant'};
  if(!env.RESEND_API_KEY||!env.RESEND_FROM_EMAIL) return {sent:false,reason:'not_configured'};
  const invitation=await issueInvitation(env.DB,applicationId,applicant.contact_email);
  if(!invitation) return {sent:false,reason:'not_eligible'};
  return await sendActivationEmail(env,{email:applicant.contact_email,...invitation});
 } catch {return {sent:false,reason:'invitation_failed'};}
}

const delays=[300,1800,7200,21600];
// Match the deployed historical bounded delivery budget; fail closed if unspecified.
function attemptLimit(env){return typeof env.INVITATION_MAX_ATTEMPTS==='string'&&/^[1-5]$/.test(env.INVITATION_MAX_ATTEMPTS)?Number(env.INVITATION_MAX_ATTEMPTS):0;}
async function enqueueInvitation(db,applicationId){
 await db.prepare("INSERT INTO ape_invitation_delivery_jobs(application_id) SELECT id FROM ape_businesses WHERE id=? AND status='approved' ON CONFLICT(application_id) DO NOTHING").bind(applicationId).run();
}
async function processInvitationRecovery(env){
 if(env.INVITATION_RECOVERY_ENABLED!=='true'||env.ONBOARDING_ENABLED!=='true'||env.AUTO_INVITATIONS_ENABLED!=='true'||env.ONBOARDING_ORIGIN!=='https://aiprofitengine.ai'||!env.DB)return {processed:0,disabled:true};
 const maxAttempts=attemptLimit(env);
 if(!maxAttempts)return {processed:0,disabled:true};
 const db=env.DB;
 // Opt-in guard: missing or incompatible ledger schema aborts delivery.
 const guardEnabled=env.INVITATION_LEGACY_GUARD_ENABLED==='true';
 const conflict="EXISTS (SELECT 1 FROM ape_replacement_invitation_ledger l WHERE l.application_id=ape_invitation_delivery_jobs.application_id) OR EXISTS (SELECT 1 FROM ape_replacement_invitation_retry_ledger r WHERE r.application_id=ape_invitation_delivery_jobs.application_id)";
 if(guardEnabled){
  await db.prepare("UPDATE ape_invitation_delivery_jobs SET status='failed',last_error_code='legacy_delivery_review_required',updated_at=CURRENT_TIMESTAMP WHERE application_id=? AND status='pending' AND ("+conflict+")").bind(Number(env.ONBOARDING_ALLOWED_APPLICATION_ID)).run();
 }
 const guard=guardEnabled?" AND NOT ("+conflict+")":"";
 // Ambiguous interrupted sends require review rather than invalidating a possibly delivered link.
 await db.prepare("UPDATE ape_invitation_delivery_jobs SET status='failed',last_error_code='interrupted_delivery_review',lease_id=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE status='processing' AND lease_until<=unixepoch()").run();
 let processed=0;
 for(let i=0;i<10;i++){
 const lease=crypto.randomUUID();
 const job=await db.prepare("UPDATE ape_invitation_delivery_jobs SET status='processing',attempts=attempts+1,lease_id=?,lease_until=unixepoch()+300,updated_at=CURRENT_TIMESTAMP WHERE application_id=(SELECT application_id FROM ape_invitation_delivery_jobs WHERE application_id=? AND status='pending' AND attempts<? AND next_attempt_at<=unixepoch()"+guard+" ORDER BY next_attempt_at,application_id LIMIT 1) RETURNING application_id,attempts").bind(lease,Number(env.ONBOARDING_ALLOWED_APPLICATION_ID),maxAttempts).first();
 if(!job)break;
 let result;
 try{result=await inviteApprovedCustomer(env,job.application_id,env.ONBOARDING_ORIGIN);}catch{result={sent:false,reason:'unknown'};}
 const reason=String(result?.reason||'unknown');
 const permanent=['invalid_applicant','not_eligible'].includes(reason);
 // Only retry failures known to precede sending; ambiguous provider outcomes require review.
 const retryable=['not_configured','disabled','environment_blocked'].includes(reason);
 const status=result?.sent?'sent':permanent?'cancelled':retryable&&job.attempts<maxAttempts?'pending':'failed';
 const code=result?.sent?null:permanent||retryable?reason:'delivery_review_required';
 await db.prepare("UPDATE ape_invitation_delivery_jobs SET status=?,next_attempt_at=unixepoch()+?,last_error_code=?,lease_id=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE application_id=? AND status='processing' AND lease_id=?").bind(status,delays[Math.min(job.attempts-1,3)],code,job.application_id,lease).run();
 processed++;
 }
 return {processed};
}

async function runProduction(env) {
 if(env.INVITATION_RECOVERY_ENABLED!=='true') return {processed:0,disabled:true};
 if(!env.DB) throw Error('Database binding missing');
 // Preserve interrupted-job quarantine even when email delivery is disabled.
 const recovered=await env.DB.prepare("UPDATE ape_invitation_delivery_jobs SET status='failed',last_error_code='interrupted_delivery_review',lease_id=NULL,lease_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE status='processing' AND lease_until<=unixepoch()").run();
 const allowed=env.ONBOARDING_ALLOWED_APPLICATION_ID;
 const enabled=attemptLimit(env)>0&&env.ONBOARDING_ENABLED==='true'&&env.AUTO_INVITATIONS_ENABLED==='true'&&env.ONBOARDING_ORIGIN==='https://aiprofitengine.ai'&&typeof allowed==='string'&&/^[1-9][0-9]*$/.test(allowed)&&Number.isSafeInteger(Number(allowed))&&Boolean(env.RESEND_API_KEY)&&Boolean(env.RESEND_FROM_EMAIL);
 const result=enabled?await processInvitationRecovery(env):{processed:0,disabled:true};
 console.info('APE_INVITATION_RECOVERY',JSON.stringify({recovered:recovered.meta.changes,processed:result.processed,delivery_disabled:!!result.disabled}));
 return result;
}
export default {
 async scheduled(controller,env,ctx){ctx.waitUntil(runProduction(env));},
 async fetch(){return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});}
};
