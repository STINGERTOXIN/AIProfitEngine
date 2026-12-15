// TEST ONLY. Not a route in the APE Pages project. Copy/bundle into a separate,
// Access-protected disposable Pages project only after explicit approval.
import {onRequestPost as requestLogin} from '../../functions/api/customer/login/request.js';

const host = 'ape-phase9f-hosted-probe.pages.dev';
const fixtureEmail = 'phase9f-probe@example.invalid';
const respond = (body,status) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function onRequestPost({request,env,waitUntil}) {
  // Do not accept production bindings, credentials, host, or arbitrary input.
  if (new URL(request.url).hostname !== host ||
      env.PHASE9F_PROBE_ENABLED !== 'true' || env.DB ||
      env.RESEND_API_KEY || env.RESEND_FROM_EMAIL ||
      !env.PHASE9F_PROBE_DB || typeof waitUntil !== 'function' ||
      !/^[a-f0-9]{64}$/.test(env.PHASE9F_PROBE_SECRET || '')) {
    return respond({error:'Not found'},404);
  }
  // Independent secret in addition to the operator-only Cloudflare Access policy.
  const presented = request.headers.get('Authorization') || '';
  if (!/^Bearer [a-f0-9]{64}$/.test(presented)) return respond({error:'Not found'},404);
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw',enc.encode(env.PHASE9F_PROBE_SECRET),
    {name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const signature = await crypto.subtle.sign('HMAC',key,enc.encode(presented.slice(7)));
  if (!await crypto.subtle.verify('HMAC',key,signature,enc.encode(env.PHASE9F_PROBE_SECRET))) {
    return respond({error:'Not found'},404);
  }
  const db = env.PHASE9F_PROBE_DB;
  try {
    // Fail closed if this is not an empty, dedicated, synthetic-only test database.
    const marker = await db.prepare("SELECT state FROM ape_phase9f_probe_guard WHERE id=1 AND purpose='isolated-phase9f-no-mail'").first();
    if (marker?.state !== 'armed') return respond({error:'Probe not armed'},409);
    const fixture = await db.prepare("SELECT (SELECT COUNT(*) FROM ape_customer_accounts) AS accounts,(SELECT COUNT(*) FROM ape_businesses) AS businesses,(SELECT COUNT(*) FROM ape_customer_login_challenges) AS challenges,(SELECT COUNT(*) FROM ape_login_rate_limits) AS buckets,(SELECT COUNT(*) FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id WHERE a.email=? AND a.status='active' AND b.status='approved') AS eligible").bind(fixtureEmail).first();
    if (fixture?.accounts !== 1 || fixture.businesses !== 1 ||
        fixture.challenges !== 0 || fixture.buckets !== 0 || fixture.eligible !== 1) {
      return respond({error:'Unsafe fixture'},409);
    }
    const claim = await db.prepare("UPDATE ape_phase9f_probe_guard SET state='claimed',claimed_at=CURRENT_TIMESTAMP WHERE id=1 AND purpose='isolated-phase9f-no-mail' AND state='armed'").run();
    if (claim.meta.changes !== 1) return respond({error:'Probe already claimed'},409);
    // Call the actual APE handler. Synthetic Request object only, no external
    // request to production. Explicitly construct env rather than copying it:
    // there is no mail key, no real recipient, and no production database.
    const origin = 'https://aiprofitengine.ai';
    const synthetic = new Request(origin+'/api/customer/login/request',{
      method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},
      body:JSON.stringify({email:fixtureEmail})
    });
    return await requestLogin({request:synthetic,env:{
      DB:db,CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,
      LOGIN_RATE_LIMIT_SECRET:env.PHASE9F_PROBE_SECRET,CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'true'
    },waitUntil});
  } catch {
    return respond({error:'Probe unavailable'},503);
  }
}
