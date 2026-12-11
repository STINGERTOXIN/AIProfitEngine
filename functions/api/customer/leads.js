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
  return reply({leads,nextBefore:rows.length>50?leads.at(-1).id:null,...(env.CUSTOMER_DRAFTS_ENABLED==='true'&&env.AI?.run&&String(session.applicationId)===env.CUSTOMER_DRAFTS_PILOT_BUSINESS_ID?{draftsEnabled:true}:{})});
 }catch{return reply({error:'Customer leads unavailable'},503);}
}

 // Customer creation never accepts a tenant ID or changes consent.
export async function onRequestPost({request,env}){
 if(env.CUSTOMER_LOGIN_ENABLED!=='true'||env.CUSTOMER_LEADS_ENABLED!=='true'||!env.DB)
  return reply({error:'Customer leads unavailable'},503);
 const url=new URL(request.url);
 if(request.headers.get('Origin')!==url.origin)return reply({error:'Forbidden'},403);
 if(url.search||!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))
  return reply({error:'Invalid request'},400);
 const tokens=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim())
  .filter(x=>x.startsWith(SESSION_COOKIE+'=')).map(x=>x.slice(SESSION_COOKIE.length+1));
 if(tokens.length!==1)return reply({error:'Sign-in required'},401);
 try{
  const session=await verifyCustomerSession(env.DB,tokens[0]);
  if(!session)return reply({error:'Sign-in required'},401);
  let body;
  try{
   const reader=request.body?.getReader();
   if(!reader)return reply({error:'Invalid body'},400);
   let size=0,raw='';const decoder=new TextDecoder('utf-8',{fatal:true});
   while(true){const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;if(size>16384){await reader.cancel();return reply({error:'Body too large'},413);}
    raw+=decoder.decode(value,{stream:true});}
   body=JSON.parse(raw+decoder.decode());
  }catch{return reply({error:'Invalid body'},400);}
  const limits={customer_name:200,customer_email:254,inquiry:4000,contact:300};
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!Object.hasOwn(limits,k))||
   Object.entries(body).some(([k,v])=>typeof v!=='string'||v.length>limits[k]))
   return reply({error:'Invalid lead'},400);
  const name=body.customer_name?.trim(),inquiry=body.inquiry?.trim(),email=body.customer_email?.trim()||null;
  if(!name||!inquiry||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
   return reply({error:'Invalid lead'},400);
  const row=await env.DB.prepare(`
   INSERT INTO ape_leads(business_id,customer_name,customer_email,inquiry,contact,status,notes,created_at,email_opt_in,email_unsubscribed)
   SELECT b.id,?,?,?,?,'new','',CURRENT_TIMESTAMP,0,0
   FROM ape_customer_sessions s
   JOIN ape_customer_accounts a ON a.id=s.account_id
   JOIN ape_businesses b ON b.id=a.application_id
   WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
     AND a.id=? AND b.id=? AND a.status='active' AND b.status='approved'
   RETURNING id
  `).bind(name,email,inquiry,body.contact?.trim()||'',await hashToken(tokens[0]),session.accountId,session.applicationId).first();
  if(!row)return reply({error:'Sign-in required'},401);
  return reply({id:row.id},201);
 }catch{return reply({error:'Customer leads unavailable'},503);}
}

export async function onRequestPatch({request,env}){
 if(env.CUSTOMER_LOGIN_ENABLED!=='true'||env.CUSTOMER_LEADS_ENABLED!=='true'||!env.DB)
  return reply({error:'Customer leads unavailable'},503);
 const url=new URL(request.url);
 if(request.headers.get('Origin')!==url.origin)return reply({error:'Forbidden'},403);
 if(url.search||!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type')||''))
  return reply({error:'Invalid request'},400);
 const tokens=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim())
  .filter(x=>x.startsWith(SESSION_COOKIE+'=')).map(x=>x.slice(SESSION_COOKIE.length+1));
 if(tokens.length!==1)return reply({error:'Sign-in required'},401);
 try{
  const session=await verifyCustomerSession(env.DB,tokens[0]);
  if(!session)return reply({error:'Sign-in required'},401);
  let body;
  try{
   const reader=request.body?.getReader();
   if(!reader)return reply({error:'Invalid body'},400);
   let size=0,raw='';const decoder=new TextDecoder('utf-8',{fatal:true});
   while(true){const {done,value}=await reader.read();if(done)break;
    size+=value.byteLength;if(size>16384){await reader.cancel();return reply({error:'Body too large'},413);}
    raw+=decoder.decode(value,{stream:true});}
   body=JSON.parse(raw+decoder.decode());
  }catch{return reply({error:'Invalid body'},400);}
  if(!body||typeof body!=='object'||Array.isArray(body)||
   Object.keys(body).some(k=>!['id','status','notes'].includes(k))||
   !Number.isSafeInteger(body.id)||body.id<1||
   (!Object.hasOwn(body,'status')&&!Object.hasOwn(body,'notes'))||
   (Object.hasOwn(body,'status')&&!['new','contacted'].includes(body.status))||
   (Object.hasOwn(body,'notes')&&(typeof body.notes!=='string'||body.notes.length>4000)))
   return reply({error:'Invalid lead update'},400);
  // Only fixed columns are editable; never change identity, contact or consent.
  const row=await env.DB.prepare(`
   UPDATE ape_leads SET status=COALESCE(?,status),notes=COALESCE(?,notes),updated_at=CURRENT_TIMESTAMP
   WHERE id=? AND business_id=? AND EXISTS (
    SELECT 1 FROM ape_customer_sessions s
    JOIN ape_customer_accounts a ON a.id=s.account_id
    JOIN ape_businesses b ON b.id=a.application_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
      AND a.id=? AND b.id=ape_leads.business_id AND a.status='active' AND b.status='approved'
   ) RETURNING id
  `).bind(body.status??null,body.notes??null,body.id,session.applicationId,await hashToken(tokens[0]),session.accountId).first();
  if(!row)return reply({error:'Lead not found'},404);
  return reply({id:row.id});
 }catch{return reply({error:'Customer leads unavailable'},503);}
}

