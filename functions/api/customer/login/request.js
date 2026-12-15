import {customerLoginOrigin} from '../../../../lib/customer-login-origin.mjs';
import {issueLoginChallenge} from '../../../../lib/customer-login.mjs';
import {sendLoginEmail} from '../../../../lib/customer-login-mail.mjs';
import {claimStageObserver} from '../../../../lib/customer-stage-observer.mjs';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const accepted=()=>reply({ok:true},202);
async function limit(db,secret,key,max){
 const encoder=new TextEncoder();
 const signingKey=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=await crypto.subtle.sign('HMAC',signingKey,encoder.encode(key));
 const bucket=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 const window=Math.floor(Date.now()/900000)*900;
 const row=await db.prepare("INSERT INTO ape_login_rate_limits(bucket,window_start,attempts) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN window_start=excluded.window_start THEN MIN(attempts+1,1000000) ELSE 1 END,window_start=excluded.window_start RETURNING attempts").bind(bucket,window).first();
 return !!row&&row.attempts<=max;
}
// Public route cannot supply a callback. The explicit no-mail probe is default off.
export function onRequestPost(context){return runCustomerLogin(context,undefined,true);}
export async function runCustomerLogin({request,env,waitUntil},observer,allowOperatorProbe=false){
 const probe=allowOperatorProbe&&request.headers.has('X-APE-Stage-Probe');
 const target=probe&&typeof env.CUSTOMER_STAGE_TRACE_ACCOUNT_ID==='string'&&/^[1-9]\d*$/.test(env.CUSTOMER_STAGE_TRACE_ACCOUNT_ID)?Number(env.CUSTOMER_STAGE_TRACE_ACCOUNT_ID):null;
 let observedStage;
 const observe=next=>{observedStage=next;try{observer?.(next);}catch{}};
 const checks={waitUntil:typeof waitUntil==='function',enabled:env.CUSTOMER_LOGIN_ENABLED==='true',database:!!env.DB,configuredOrigin:!!customerLoginOrigin(env),requestOrigin:new URL(request.url).origin===env.ONBOARDING_ORIGIN};
 if(!Object.values(checks).every(Boolean)){console.warn('Customer login configuration rejected',checks);return reply({error:'Sign-in unavailable'},503);}
 if(request.headers.get('Origin')!==env.ONBOARDING_ORIGIN)return reply({error:'Forbidden'},403);
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'JSON required'},415);
 const ip=request.headers.get('CF-Connecting-IP');
 const transportChecks={clientIp:!!ip&&ip.length<=64,rateLimitSecret:typeof env.LOGIN_RATE_LIMIT_SECRET==='string'&&/^[a-f0-9]{64}$/.test(env.LOGIN_RATE_LIMIT_SECRET)};
 if(!Object.values(transportChecks).every(Boolean)){console.warn('Customer login transport rejected',transportChecks);return reply({error:'Sign-in unavailable'},503);}
 const reader=request.body?.getReader();if(!reader)return reply({error:'Invalid request'},400);
 let timer,size=0,chunks=[],email;
 try{
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),3000)});
 while(true){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;size+=value.byteLength;if(size>1024)return reply({error:'Invalid request'},413);chunks.push(value);}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 email=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))?.email;
 }catch{return reply({error:'Invalid request'},400);}finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
 if(typeof email!=='string'||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({error:'Invalid request'},400);
 email=email.trim().toLowerCase();
 // Reserved diagnostic header never causes mail, even if disabled or unauthorized.
 if(probe&&(env.CUSTOMER_STAGE_TRACE_ENABLED!=='true'||!Number.isSafeInteger(target)))return accepted();
 try{
 if(!await limit(env.DB,env.LOGIN_RATE_LIMIT_SECRET,'ip:'+ip,10))return reply({error:'Try again later'},429);
 if(!await limit(env.DB,env.LOGIN_RATE_LIMIT_SECRET,'global',100))return reply({error:'Try again later'},429);
 if(!await limit(env.DB,env.LOGIN_RATE_LIMIT_SECRET,'email:'+email,3)){console.info('Customer login outcome: email_rate_limited');return accepted();}
 if(probe){
  // Only the reserved, enabled, already rate-limited operator path emits one fixed outcome.
  observer=await claimStageObserver({request,env,waitUntil,onOutcome:label=>console.info('Customer stage probe outcome: '+label)});
  if(!observer)return accepted();
 }
 // Keep account-dependent work outside the public response path.
 // Optional, non-identifying correlation for the short-lived diagnostic window.
 const diagnosticId=env.CUSTOMER_LOGIN_DIAGNOSTICS_ENABLED==='true'?crypto.randomUUID():null;
 let stage='schedule';
 const trace=next=>{
  stage=next;
  if(diagnosticId)console.info('Customer login diagnostic: '+diagnosticId+' '+next);
 };
 trace('schedule');
 waitUntil((async()=>{
 try{
 trace('background_started');
 trace('lookup_started');observe('lookup_started');
 const rows=await env.DB.prepare("SELECT a.id,a.email FROM ape_customer_accounts a JOIN ape_businesses b ON b.id=a.application_id WHERE a.email=? COLLATE NOCASE AND a.status='active' AND b.status='approved' LIMIT 2").bind(email).all();
 observe(!Array.isArray(rows.results)?'lookup_invalid_shape':rows.results.length===0?'lookup_zero':rows.results.length===1?'lookup_one':'lookup_multiple');
 // Ambiguous email ownership fails closed until account selection is designed.
 if(rows.results?.length!==1){trace('account_not_unique_or_ineligible');console.info('Customer login outcome: account_not_unique_or_ineligible');return;}
 trace('lookup_matched');
 const account=rows.results[0];
 if(probe&&account.id!==target){observe('account_outside_scope');return;}
 trace('challenge_started');
 const challenge=await issueLoginChallenge(env.DB,account.id,observe);
 if(!challenge){trace('challenge_not_issued');console.info('Customer login outcome: challenge_not_issued');return;}
 trace('challenge_issued');observe('challenge_ready');
 if(probe){observe('provider_suppressed');return;}
 trace('provider_started');observe('provider_started');
 const delivery=await sendLoginEmail(env,{email:account.email,...challenge},env.ONBOARDING_ORIGIN);
 observe('provider_finished');
 const outcome=delivery.sent?'provider_accepted':(['disabled','invalid','not_configured','provider_rejected','transport_failure'].includes(delivery.reason)?delivery.reason:'unknown');
 trace(outcome);
 console.info('Customer login outcome: '+outcome);
 }catch{
  if(observedStage)observe('failed_at_'+observedStage);
  if(diagnosticId)console.info('Customer login diagnostic: '+diagnosticId+' failed_at_'+stage);
  console.error('Customer login delivery task failed');
 }
 })());
 if(diagnosticId)console.info('Customer login diagnostic: '+diagnosticId+' scheduled');
 return accepted();
 }catch{console.error('Customer login synchronous rate-limit or scheduling failure');return reply({error:'Sign-in unavailable'},503);}
}
export function onRequestGet(){return reply({error:'POST required'},405);}
