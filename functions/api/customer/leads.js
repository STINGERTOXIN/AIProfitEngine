import {SESSION_COOKIE,verifyCustomerSession} from '../../../lib/customer-sessions.mjs';
import {hashToken} from '../../../lib/onboarding.mjs';

const reply=(body,status=200)=>Response.json(body,{status,headers:{
 'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
 'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"
}});

export async function onRequestGet({request,env}){
 if(env.CUSTOMER_LOGIN_ENABLED!=='true'||env.CUSTOMER_LEADS_ENABLED!=='true'||!env.DB)
  return reply({error:'Customer leads unavailable'},503);
 const tokens=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim())
  .filter(x=>x.startsWith(SESSION_COOKIE+'=')).map(x=>x.slice(SESSION_COOKIE.length+1));
 if(tokens.length!==1)return reply({error:'Sign-in required'},401);
 try{
  const session=await verifyCustomerSession(env.DB,tokens[0]);
  if(!session)return reply({error:'Sign-in required'},401);
  const url=new URL(request.url);
  if([...url.searchParams.keys()].some(k=>k!=='before')||url.searchParams.getAll('before').length>1)
   return reply({error:'Invalid query'},400);
  const cursor=url.searchParams.get('before');
  const before=cursor===null?Number.MAX_SAFE_INTEGER:Number(cursor);
  if(cursor!==null&&(!/^[1-9][0-9]*$/.test(cursor)||!Number.isSafeInteger(before)))
   return reply({error:'Invalid cursor'},400);
  // Recheck session and business authorization in the same statement as the read.
  // LEFT JOIN distinguishes an authorized empty result from a revoked session.
  const {results}=await env.DB.prepare(`
   SELECT l.id,l.customer_name,l.customer_email,l.inquiry,l.status,
          l.contact,l.notes,l.follow_up_date,l.created_at,l.updated_at,
          l.email_opt_in,l.email_unsubscribed
   FROM ape_customer_sessions s
   JOIN ape_customer_accounts a ON a.id=s.account_id
   JOIN ape_businesses b ON b.id=a.application_id
   LEFT JOIN ape_leads l ON l.business_id=b.id AND l.id<?
   WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
     AND a.id=? AND b.id=? AND a.status='active' AND b.status='approved'
   ORDER BY l.id DESC LIMIT 51
  `).bind(before,await hashToken(tokens[0]),session.accountId,session.applicationId).all();
  if(!results.length)return reply({error:'Sign-in required'},401);
  const rows=results.filter(row=>row.id!==null);
  const leads=rows.slice(0,50);
  return reply({leads,nextBefore:rows.length>50?leads.at(-1).id:null});
 }catch{return reply({error:'Customer leads unavailable'},503);}
}
