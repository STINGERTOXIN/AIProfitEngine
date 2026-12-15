// Draft-only internal helper. Default-off, no production activation.
const stages=new Set(['lookup_started','lookup_zero','lookup_one','lookup_multiple','lookup_invalid_shape','account_id_invalid','token_started','token_ready','hash_started','hash_ready','insert_started','insert_zero','insert_one','insert_unexpected','challenge_ready','provider_started','provider_finished','provider_suppressed','account_outside_scope']);
const labels=new Set([...stages,...Array.from(stages,s=>'failed_at_'+s)]);
const hex=/^[a-f0-9]{64}$/;
export async function claimStageObserver({request,env,waitUntil,now=Date.now}){
 try{
  const db=env.CUSTOMER_STAGE_TRACE_DB;
  if(env.CUSTOMER_STAGE_TRACE_ENABLED!=='true'||!db||db===env.DB||typeof waitUntil!=='function')return null;
  const secret=env.CUSTOMER_STAGE_TRACE_SECRET,presented=request.headers.get('X-APE-Stage-Probe')||'';
  if(typeof secret!=='string'||!hex.test(secret)||!hex.test(presented))return null;
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  const signature=await crypto.subtle.sign('HMAC',key,enc.encode(presented));
  if(!await crypto.subtle.verify('HMAC',key,signature,enc.encode(secret)))return null;
  const t=now(),id=crypto.randomUUID();
  const claim=await db.prepare("UPDATE ape_stage_trace_gate SET state='claimed',trace_id=? WHERE id=1 AND purpose='ape-stage-only-v1' AND state='armed' AND starts_at<=? AND expires_at>? AND expires_at-starts_at BETWEEN 1 AND 900000 RETURNING expires_at").bind(id,t,t).first();
  if(!Number.isSafeInteger(claim?.expires_at)||claim.expires_at<=t)return null;
  let seq=0,tail=Promise.resolve();
  return stage=>{
   if(!labels.has(stage)||seq>=24||now()>=claim.expires_at)return;
   const index=++seq;
   // Queue independent stage writes, not just a final result; never change auth outcome on failure.
   tail=tail.then(async()=>{
    if(now()>=claim.expires_at)return;
    await db.prepare("INSERT INTO ape_stage_trace_events(trace_id,seq,stage) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM ape_stage_trace_gate WHERE id=1 AND state='claimed' AND trace_id=? AND expires_at>?)").bind(id,index,stage,id,now()).run();
   }).catch(()=>{});
   try{waitUntil(tail);}catch{}
  };
 }catch{return null;}
}
