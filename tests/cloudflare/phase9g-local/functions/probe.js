// LOCAL EMULATOR ONLY. Not a product route or a hosted diagnostic tool.
import {runCustomerLogin} from '../../../../functions/api/customer/login/request.js';
const allow=new Set(['lookup_started','lookup_zero','lookup_one','lookup_multiple','lookup_invalid_shape','account_id_invalid','token_started','token_ready','hash_started','hash_ready','insert_started','insert_zero','insert_one','insert_unexpected','challenge_ready','provider_started','provider_finished']);
const reply=(status)=>Response.json(status===202?{ok:true}:{error:'Probe unavailable'},{status,headers:{'Cache-Control':'no-store'}});
export async function onRequestPost({request,env,waitUntil}){
 if(new URL(request.url).hostname!=='phase9g.invalid'||env.PHASE9G_LOCAL_ONLY!=='true'||env.DB||env.RESEND_API_KEY||env.RESEND_FROM_EMAIL||!env.PHASE9G_DB||typeof waitUntil!=='function')return reply(404);
 const db=env.PHASE9G_DB,now=Date.now();
 // The claim is atomic across isolates, expires, and can only use this test sentinel.
 const claim=await db.prepare("UPDATE phase9g_test_guard SET state='claimed' WHERE id=1 AND purpose='synthetic-local-only' AND state='armed' AND starts_at<=? AND expires_at>? AND expires_at-starts_at BETWEEN 1 AND 900000").bind(now,now).run();
 if(claim.meta.changes!==1)return reply(409);
 const fixture=await db.prepare("SELECT (SELECT COUNT(*) FROM ape_businesses) AS businesses,(SELECT COUNT(*) FROM ape_customer_accounts) AS accounts,(SELECT COUNT(*) FROM ape_customer_login_challenges) AS challenges,(SELECT COUNT(*) FROM ape_login_rate_limits) AS buckets,(SELECT COUNT(*) FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id WHERE a.email='phase9g@example.invalid' AND a.status='active' AND b.status='approved') AS eligible").first();
 if(fixture.businesses!==1||fixture.accounts!==1||fixture.challenges!==0||fixture.buckets!==0||fixture.eligible!==1)return reply(409);
 const expiry=(await db.prepare('SELECT expires_at FROM phase9g_test_guard WHERE id=1').first()).expires_at;
 const stages=[],id=crypto.randomUUID();
 const record=s=>{if(Date.now()<expiry&&stages.length<24&&(allow.has(s)||(typeof s==='string'&&s.startsWith('failed_at_')&&allow.has(s.slice(10)))))stages.push(s);};
 const origin='https://aiprofitengine.ai';
 // The callback is available only to this internal, local-only invocation.
 return runCustomerLogin({request:new Request(origin+'/api/customer/login/request',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({email:'phase9g@example.invalid'})}),env:{DB:db,CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'false'},waitUntil:task=>waitUntil((async()=>{
  await task;
  // Persist only bounded stage labels after task completion; missing records do not prove cancellation.
  await db.prepare('UPDATE phase9g_test_guard SET trace_id=?,stages=? WHERE id=1 AND state=\'claimed\'').bind(id,JSON.stringify(stages)).run();
 })())},record);
}
