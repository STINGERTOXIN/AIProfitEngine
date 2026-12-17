// LOCAL TEST CONTROL API ONLY. Never deploy. The transport is an in-memory counter.
import {prepareInvitation,beginTransport,finishTransport,quarantineExpired} from './claim.mjs';
import {coordinateInvitation} from './coordinate.mjs';
export default {async fetch(request,env){
 const {op,args,statements,sql,mode='normal',enabled=true}=await request.json();
 const db=env.TEST_DB;
 let value;
 if(op==='exec')value=await db.batch(statements.map(statement=>db.prepare(statement)));
 else if(op==='query')value=(await db.prepare(sql).all()).results;
 else if(op==='quarantine')value=await quarantineExpired(db);
 else if(op==='coordinate'){
   let attempts=0;
   let finished=false;
   const status=await coordinateInvitation({
     enabled,
     prepare:async()=>{const result=await prepareInvitation(db,args);if(mode==='lost_prepare'&&result)throw Error('simulated lost committed response');return result;},
     begin:async claimId=>{const result=await beginTransport(db,{app:args.app,claimId,email:args.email});if(mode==='lost_begin'&&result)throw Error('simulated lost committed response');return result;},
     transport:async()=>{attempts++;if(mode==='provider_unknown')throw Error('simulated lost provider response');if(mode==='provider_false')return false;return true;},
     finish:async(claimId,outcome)=>{
        if(mode==='finish_unavailable')throw new Error('simulated unavailable storage');
        const result=await finishTransport(db,{app:args.app,claimId,outcome});finished=true;
        if(mode==='lost_finish')throw new Error('simulated lost committed response');
        return result;
     }
   });
   value={status,attempts,finished};
 }else return new Response('unknown',{status:400});
 return Response.json(value);
}};
