import {authorized} from '../../../lib/preview-access.mjs';
import {hashToken} from '../../../lib/onboarding.mjs';
import {sessionCookie} from '../../../lib/customer-sessions.mjs';
const origin='https://phase9d-pilot-dashboard-2026.aiprofitengine.pages.dev';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"};
const reply=(status)=>Response.json({error:'Test sign-in unavailable'},{status,headers});
export async function onRequestPost({request,env}){
 if(new URL(request.url).origin!==origin||env.ONBOARDING_ORIGIN!==origin||env.CUSTOMER_PREVIEW_LOGIN_ENABLED!=='true'||env.CUSTOMER_LOGIN_ENABLED!=='true'||env.CUSTOMER_DRAFTS_PILOT_BUSINESS_ID!=='9001'||env.PREVIEW_TEST_SIGNIN_ENABLED!=='true'||!env.PREVIEW_TEST_ACCESS_AUD||!env.DB)return reply(404);
 if(request.headers.get('Origin')!==origin)return reply(403);
 try{
 if(!await authorized(request,{...env,ACCESS_AUD:env.PREVIEW_TEST_ACCESS_AUD}))return reply(403);
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 const maxAge=900;
 const hash=await hashToken(token);
 const result=await env.DB.prepare("INSERT INTO ape_customer_sessions(token_hash,account_id,expires_at) SELECT ?,a.id,? FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id JOIN ape_preview_test_guard g ON g.business_id=b.id WHERE b.id=9001 AND a.status='active' AND b.status='approved' AND g.purpose='phase9d-isolated-preview'").bind(hash,Math.floor(Date.now()/1000)+maxAge).run();
 if(result.meta?.changes!==1)return reply(403);
 return new Response(null,{status:303,headers:{...headers,Location:'/customer-portal','Set-Cookie':sessionCookie(token,maxAge)}});
 }catch{return reply(503);}
}
export async function onRequestGet({request,env}){
 if(new URL(request.url).origin!==origin||env.ONBOARDING_ORIGIN!==origin||env.CUSTOMER_PREVIEW_LOGIN_ENABLED!=='true'||env.CUSTOMER_LOGIN_ENABLED!=='true'||env.CUSTOMER_DRAFTS_PILOT_BUSINESS_ID!=='9001'||env.PREVIEW_TEST_SIGNIN_ENABLED!=='true'||!env.PREVIEW_TEST_ACCESS_AUD||!env.DB)return reply(404);
 try{if(!await authorized(request,{...env,ACCESS_AUD:env.PREVIEW_TEST_ACCESS_AUD}))return reply(403);
 return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Restricted APE test sign-in</title><h1>Restricted test business 9001</h1><p>Preview only. No email will be sent.</p><form method="post"><button>Start 15-minute test session</button></form></html>',{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
 }catch{return reply(503);}
}
