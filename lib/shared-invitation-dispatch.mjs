// Inactive server-side boundary. No routes, provider client, scheduler or fallback.
// authorize must verify the authenticated actor/event, operation, application and
// recipient against trusted server policy. Never accept these dependencies from JSON.
import {enqueueCandidate, leaseCandidate} from './shared-invitation-queue.mjs';
import {deliverSharedInvitation} from './shared-invitation-service.mjs';

const origin = 'https://aiprofitengine.ai';
const recovery = new Set(['controlled', 'scheduled', 'standalone']);

export async function dispatchInvitation(env, {action, app, requestOrigin} = {},
                                         {authorize, transport} = {}) {
  if (env?.SHARED_INVITATIONS_ENABLED !== 'true' ||
      env.ONBOARDING_ENABLED !== 'true' || env.AUTO_INVITATIONS_ENABLED !== 'true' ||
      env.REPLACEMENT_INVITATION_ENABLED !== 'false' ||
      env.REPLACEMENT_RETRY_ENABLED !== 'false') return 'disabled';

  // No replacement or retry admission. One allowlisted application per deployment.
  const queued = action === 'enqueue' || recovery.has(action);
  if (!queued && action !== 'direct') return 'policy_blocked';
  if (!Number.isSafeInteger(app) || app <= 0 ||
      env.ONBOARDING_ALLOWED_APPLICATION_ID !== String(app) ||
      env.ONBOARDING_ORIGIN !== origin ||
      (['direct','controlled','enqueue'].includes(action) && requestOrigin !== origin))
    return 'policy_blocked';

  const db = env.DB;
  const budget = env.INVITATION_MAX_ATTEMPTS;
  if (!db || typeof authorize !== 'function' ||
      (action !== 'enqueue' && typeof transport !== 'function') ||
      (queued && (env.INVITATION_RECOVERY_ENABLED !== 'true' ||
        typeof budget !== 'string' || !/^[1-5]$/.test(budget)))) return 'configuration_blocked';

  try {
    // Resolve the recipient independently of the browser or queue payload.
    const row = await db.prepare(
      "SELECT contact_email FROM ape_businesses WHERE id=? AND status='approved'"
    ).bind(app).first();
    const email = row?.contact_email;
    if (typeof email !== 'string' || email.length > 254 ||
        !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email) ||
        await authorize({action, app, email}) !== true) return 'policy_blocked';

    const input = {enabled:true, app, email};
    if (action === 'enqueue')
      return await enqueueCandidate(db, input) ? 'queued' : 'claim_blocked';

    const lease = queued ? await leaseCandidate(db, {...input, budget}) : null;
    if (queued && !lease) return 'claim_blocked';
    const result = await deliverSharedInvitation({
      ...input, db, transport, source:queued ? 'recovery' : 'direct',
      leaseId:lease?.leaseId ?? null
    });
    // A committed lease must never be recycled after a subsequent admission failure.
    return queued && result === 'claim_blocked' ? 'review_required' : result;
  } catch {
    return 'review_required';
  }
}
