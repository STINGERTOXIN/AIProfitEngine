// Inactive candidate: no production entrypoint imports this service.
// Caller must enforce authenticated authorization, rollout and recipient policy.
import {prepareInvitation,beginTransport,finishTransport} from './shared-invitation-ownership.mjs';
import {coordinateInvitation} from './shared-invitation-coordinator.mjs';
export async function deliverSharedInvitation({enabled,db,app,email,source,leaseId=null,transport}={}){
 if(enabled!==true)return 'disabled';
 if(!db||typeof transport!=='function')return 'configuration_blocked';
 const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 const expires=Math.floor(Date.now()/1000)+86400;
 return coordinateInvitation({enabled:true,
  prepare:()=>prepareInvitation(db,{app,email,hash,tokenExpires:expires,source,leaseId}),
  begin:claimId=>beginTransport(db,{app,claimId,email}),
  transport:async()=> (await transport({email,token,expires}))?.sent===true,
  finish:(claimId,outcome)=>finishTransport(db,{app,claimId,outcome})
 });
}
