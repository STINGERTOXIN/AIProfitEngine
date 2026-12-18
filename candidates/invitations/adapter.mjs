// No deployed imports. Wire only in a separately reviewed, coordinated release.
import {dispatchInvitation} from '../../lib/shared-invitation-dispatch.mjs';
import {admissionStatement} from '../../lib/shared-invitation-queue.mjs';
import {sendActivationEmail} from '../../lib/onboarding-mail.mjs';

const origin = 'https://aiprofitengine.ai';
const present = value => typeof value === 'string' && value.trim().length > 0;

function permitted(env, app, queued) {
  const email = env.SHARED_INVITATION_RECIPIENT;
  return env.SHARED_INVITATIONS_ENABLED === 'true' && env.ONBOARDING_ENABLED === 'true' &&
    env.AUTO_INVITATIONS_ENABLED === 'true' && env.ONBOARDING_ORIGIN === origin &&
    env.REPLACEMENT_INVITATION_ENABLED === 'false' && env.REPLACEMENT_RETRY_ENABLED === 'false' &&
    Number.isSafeInteger(app) && app > 0 && String(app) === env.ONBOARDING_ALLOWED_APPLICATION_ID &&
    typeof email === 'string' && email.length <= 254 && /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email) &&
    present(env.RESEND_API_KEY) && present(env.RESEND_FROM_EMAIL) && !!env.DB &&
    (queued ? env.INVITATION_RECOVERY_ENABLED === 'true' &&
      typeof env.INVITATION_MAX_ATTEMPTS === 'string' && /^[1-5]$/.test(env.INVITATION_MAX_ATTEMPTS)
      : env.INVITATION_RECOVERY_ENABLED === 'false');
}

async function deliver(env, app, action) {
  if (!permitted(env, app, action !== 'direct')) return 'disabled';
  return dispatchInvitation(env, {app, action, requestOrigin:origin}, {
    authorize: candidate => candidate.email === env.SHARED_INVITATION_RECIPIENT,
    transport: message => sendActivationEmail(env, message)
  });
}

// Build-time injection reuses the deployed source's JWT verifier and bounded reader.
export function adminPost({authorized, readBounded, reply}) {
  return async ({request, env}) => {
    if (env.SHARED_INVITATIONS_ENABLED !== 'true' || env.ADMIN_SUBSCRIBERS_ENABLED !== 'true' ||
        env.ADMIN_REVIEW_AUDIT_ENABLED !== 'true' || !env.DB) return reply({error:'Unavailable'},503);
    if (request.method !== 'POST' || new URL(request.url).origin !== origin ||
        request.headers.get('Origin') !== origin || !await authorized(request,env))
      return reply({error:'Forbidden'},403);
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      return reply({error:'JSON required'},415);
    let body;
    try {
      const bytes = await readBounded(request.body,2048,AbortSignal.timeout(5000));
      body = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    } catch { return reply({error:'Invalid request'},400); }
    const id = body?.id;
    const controlled = body?.action === 'recover_invitation';
    if (!Number.isSafeInteger(id) || id < 1 || Object.keys(body).length !== 2 ||
        (!controlled && !['approved','rejected'].includes(body.status)))
      return reply({error:'Invalid decision'},400);
    const queued = env.INVITATION_RECOVERY_ENABLED === 'true';
    if ((controlled && env.ADMIN_INVITATION_RECOVERY_ENABLED !== 'true') ||
        !permitted(env,id,controlled || queued)) return reply({error:'Unavailable'},403);

    const db = env.DB;
    const email = env.SHARED_INVITATION_RECIPIENT;
    try {
      if (controlled) {
        const admission = await admissionStatement(db,{app:id,email,mode:'controlled'});
        const result = await admission.run();
        return result.meta.changes === 1 ? reply({ok:true,id,queued:true},202)
          : reply({error:'Ineligible or already queued'},409);
      }
      const status = body.status;
      const requestId = crypto.randomUUID();
      const statements = [
        db.prepare("UPDATE ape_businesses SET status=? WHERE id=? AND status='pending' AND contact_email=?")
          .bind(status,id,email),
        db.prepare(`INSERT INTO ape_application_review_events
          (application_id, actor_email, old_status, new_status, request_id)
          SELECT ?,?,'pending',?,? WHERE changes()=1`)
          .bind(id,env.ADMIN_EMAIL.trim().toLowerCase(),status,requestId)
      ];
      if (queued && status === 'approved')
        statements.push(await admissionStatement(db,{app:id,email,mode:'approval'}));
      const [decision,audit,job] = await db.batch(statements);
      if (decision.meta.changes !== 1) return reply({error:'Decision conflict'},409);
      if (audit.meta.changes !== 1) throw Error('Audit incomplete');
      // No separate decision mail in this isolated release. Never fall back to a legacy sender.
      let reason = 'not_approved';
      if (status === 'approved') reason = queued
        ? (job?.meta.changes === 1 ? 'queued' : 'review_required')
        : await deliver(env,id,'direct');
      return reply({ok:true,id,status,requestId,email:{sent:false,reason:'disabled'},
        onboarding:{sent:reason === 'provider_accepted',queued:reason === 'queued',reason}});
    } catch {
      return reply({error:'Review required. Do not retry.'},503);
    }
  };
}

export function recoveryWorker(action) {
  if (!['scheduled','standalone'].includes(action)) throw new TypeError('Invalid scheduler');
  return {
    fetch: () => new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}}),
    scheduled(controller,env,ctx) {
      ctx.waitUntil((async()=>{
        if (env.SHARED_INVITATION_SCHEDULER !== action || !present(env.SHARED_INVITATION_CRON) ||
            controller.cron !== env.SHARED_INVITATION_CRON) return 'disabled';
        const state = await deliver(env,Number(env.ONBOARDING_ALLOWED_APPLICATION_ID),action);
        if (state === 'review_required') throw Error('Invitation requires manual review');
        return state;
      })());
    }
  };
}
