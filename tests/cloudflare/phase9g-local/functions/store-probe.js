// LOCAL EMULATOR ONLY. Never deploy this test route to any hosted project.
import {runCustomerLogin} from '../../../../functions/api/customer/login/request.js';
import {claimStageObserver} from '../../../../lib/customer-stage-observer.mjs';
const reply=status=>Response.json({error:'Probe unavailable'},{status});
export async function onRequestPost({request,env,waitUntil}){
 if(new URL(request.url).hostname!=='phase9g.invalid'||env.PHASE9G_LOCAL_ONLY!=='true'||env.DB||env.RESEND_API_KEY||env.RESEND_FROM_EMAIL||!env.PHASE9G_DB||!env.PHASE9G_STORE)return reply(404);
 const db=env.PHASE9G_DB;
 const trace=await claimStageObserver({request,env:{DB:db,CUSTOMER_STAGE_TRACE_DB:env.PHASE9G_STORE,CUSTOMER_STAGE_TRACE_ENABLED:'true',CUSTOMER_STAGE_TRACE_SECRET:env.PHASE9G_TEST_SECRET},waitUntil});
 if(!trace)return reply(409);
 const fixture=await db.prepare("SELECT (SELECT COUNT(*) FROM ape_businesses) businesses,(SELECT COUNT(*) FROM ape_customer_accounts) accounts,(SELECT COUNT(*) FROM ape_customer_login_challenges) challenges,(SELECT COUNT(*) FROM ape_login_rate_limits) buckets,(SELECT COUNT(*) FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id WHERE a.email='phase9g@example.invalid' AND a.status='active' AND b.status='approved') eligible").first();
 if(fixture.businesses!==1||fixture.accounts!==1||fixture.challenges!==0||fixture.buckets!==0||fixture.eligible!==1)return reply(409);
 const origin='https://aiprofitengine.ai';
 return runCustomerLogin({request:new Request(origin+'/api/customer/login/request',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({email:'phase9g@example.invalid'})}),env:{DB:db,CUSTOMER_LOGIN_ENABLED:'true',ONBOARDING_ORIGIN:origin,LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64),CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED:'false'},waitUntil},trace);
}
