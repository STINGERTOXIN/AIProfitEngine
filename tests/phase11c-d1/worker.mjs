// LOCAL ONLY. Never deploy this test control API.
import {prepareInvitation,beginTransport,finishTransport,quarantineExpired} from './claim.mjs';
import {enqueueCandidate,leaseCandidate} from './queue.mjs';
export default {async fetch(request,env){
 const {op,args,statements,sql}=await request.json();
 const db=env.TEST_DB;
 let value;
 switch(op){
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
