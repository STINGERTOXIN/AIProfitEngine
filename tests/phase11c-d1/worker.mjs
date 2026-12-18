// LOCAL ONLY. Never deploy this test control API.
import {prepareInvitation,beginTransport,finishTransport,quarantineExpired} from './claim.mjs';
import {enqueueCandidate,leaseCandidate} from './queue.mjs';
import {deliverSharedInvitation} from './shared-invitation-service.mjs';
import {dispatchInvitation} from './shared-invitation-dispatch.mjs';
export default {async fetch(request,env){
 const {op,args,statements,sql}=await request.json();
 const db=env.TEST_DB;
 let value;
 switch(op){
  case 'dispatch': {
   let sends=0;
   const state=await dispatchInvitation({...args.config,DB:db},args.input,{
    authorize:async ({email})=>args.allowed===true && email===args.expected,
    transport:async message=>{
     sends++;
     if(message.email!==args.expected || args.unknown) throw Error('uncertain');
     return {sent:true};
    }
   });
   value={state,sends};
   break;
  }
  case 'service': {let sends=0;const state=await deliverSharedInvitation({...args,db,transport:async()=>{sends++;return {sent:args.accepted===true}}});value={state,sends};break;}
  case 'exec': value=await db.batch(statements.map(statement=>db.prepare(statement)));break;
  case 'query': value=(await db.prepare(sql).all()).results;break;
  case 'prepare': value=await prepareInvitation(db,args);break;
  case 'begin': value=await beginTransport(db,args);break;
  case 'finish': value=await finishTransport(db,args);break;
  case 'enqueue': value=await enqueueCandidate(db,args);break;
  case 'lease': value=await leaseCandidate(db,args);break;
  case 'quarantine': value=await quarantineExpired(db);break;
  default:return new Response('unknown',{status:400});
 }
 return Response.json(value);
}};
