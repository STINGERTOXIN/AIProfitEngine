// Standalone dashboard bundle for dedicated replacement Worker.
// Draft retry-only variant; not deployed.
// Internal primitives only. No public route or session issuance.
async function hashToken(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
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
      method:'POST', redirect:'manual', signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:env.RESEND_FROM_EMAIL,to:[email],subject:'AI Profit Engine — Activate your pilot account',text:'Your pilot application has been approved. To activate your account, open '+url+' and confirm activation before the invitation expires. This invitation does not start a paid service. If you did not request this, ignore this email.'})
    });
    if (!response.ok) {
      console.warn('APE_INVITATION_MAIL_HTTP', JSON.stringify({status:Number.isInteger(response.status)?response.status:null}));
      return {sent:false, reason:'provider_rejected'};
    }
    return {sent:true};
  } catch (error) {
    const kind=['TypeError','TimeoutError','AbortError'].includes(error?.name)?error.name:'OtherError';
    console.warn('APE_INVITATION_MAIL_TRANSPORT', JSON.stringify({kind}));
    return {sent:false, reason:'transport_failure'};
  }
}


// Internal only: no public endpoint, no scheduler, no automatic retry.
export async function prepareReplacement(env, send = sendActivationEmail) {
 const db=env.DB, email=env.REPLACEMENT_RECIPIENT;
 if(env.REPLACEMENT_RETRY_ENABLED!=='true' ||
    env.REPLACEMENT_INVITATION_ENABLED!=='false' || env.AUTO_INVITATIONS_ENABLED!=='false' || env.INVITATION_RECOVERY_ENABLED!=='false' ||
    env.ONBOARDING_ENABLED!=='true' || env.ONBOARDING_ORIGIN!=='https://aiprofitengine.ai' ||
    env.ONBOARDING_ALLOWED_APPLICATION_ID!=='18' || !db ||
    typeof email!=='string' || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !env.RESEND_API_KEY || env.RESEND_FROM_EMAIL!=='welcome@aiprofitengine.ai') return {status:'disabled'};
 const claim=crypto.randomUUID();
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 const hash=await hashToken(token), expires=Math.floor(Date.now()/1000)+86400;
 const results=await db.batch([
  db.prepare(`INSERT INTO ape_replacement_invitation_retry_ledger(application_id,claim_id,status)
   SELECT a.application_id,?,'claimed' FROM ape_customer_accounts a
   JOIN ape_businesses b ON b.id=a.application_id
   JOIN ape_invitation_delivery_jobs j ON j.application_id=a.application_id
   WHERE a.application_id=18 AND a.status='invited' AND b.status='approved'
   AND lower(trim(a.email))=lower(?) AND lower(trim(b.contact_email))=lower(?)
   AND EXISTS (SELECT 1 FROM ape_replacement_invitation_ledger original WHERE original.application_id=a.application_id AND original.status='review_required')
   AND j.status='sent' AND j.attempts=2 AND j.last_error_code IS NULL
   AND j.lease_id IS NULL AND j.lease_until IS NULL
   AND EXISTS (SELECT 1 FROM ape_invitation_retry_history h WHERE h.application_id=18 AND h.attempts=1 AND h.status='failed')
   AND NOT EXISTS (SELECT 1 FROM ape_activation_tokens t WHERE t.account_id=a.id AND (t.revoked_at IS NULL OR t.consumed_at IS NOT NULL))
   ON CONFLICT(application_id) DO NOTHING`).bind(claim,email,email),
  db.prepare(`INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at)
   SELECT ?,a.id,? FROM ape_customer_accounts a JOIN ape_replacement_invitation_retry_ledger l
   ON l.application_id=a.application_id WHERE l.application_id=18 AND l.claim_id=? AND l.status='claimed'`).bind(hash,expires,claim)
 ]);
 if(results[0].meta.changes!==1 || results[1].meta.changes!==1) return {status:'blocked'};
 let status='review_required';
 try { if((await send(env,{email,token,expires}))?.sent===true) status='provider_accepted'; } catch {}
 const finalize=db.prepare("UPDATE ape_replacement_invitation_retry_ledger SET status=?,finished_at=CURRENT_TIMESTAMP WHERE application_id=18 AND claim_id=? AND status='claimed'").bind(status,claim);
 let result;
 if(status==='review_required') {
  const results=await db.batch([
   db.prepare('UPDATE ape_activation_tokens SET revoked_at=unixepoch() WHERE token_hash=? AND revoked_at IS NULL AND consumed_at IS NULL').bind(hash),
   finalize
  ]);
  result=results[1];
 } else {
  result=await finalize.run();
 }
 if(result.meta.changes!==1) return {status:'review_required'};
 return {status};
}

// No HTTP mutation or public send endpoint. No automatic retry.
// Scheduled invocation requires explicit send approval; do not configure yet.
export default {
  async fetch() {
    return new Response('Not found', {status:404, headers:{'Cache-Control':'no-store'}});
  },
  async scheduled(controller, env, ctx) {
    if (env.REPLACEMENT_RETRY_ENABLED !== 'true') {
      console.info('APE_REPLACEMENT_INVITATION', JSON.stringify({status:'disabled'}));
      return;
    }
    ctx.waitUntil((async()=>{
      try {
        const result=await prepareReplacement(env);
        console.info('APE_REPLACEMENT_INVITATION', JSON.stringify({status:result.status}));
      } catch {
        console.error('APE_REPLACEMENT_INVITATION', JSON.stringify({status:'review_required'}));
      }
    })());
  }
};
