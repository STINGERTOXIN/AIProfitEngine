// Isolated test entrypoint, never mounted as a Pages Function.
import {onRequestPost} from '../../functions/api/customer/login/request.js';
export default {
 async fetch(request,env,ctx){
  if(new URL(request.url).pathname!=='/api/customer/login/request'||request.method!=='POST')
   return new Response(null,{status:404});
  // Preserve real workerd waitUntil semantics. The disposable marker is written
  // only after the handler's background promise settles, not before its 202.
  return onRequestPost({request,env,waitUntil:task=>ctx.waitUntil(
   task.then(()=>env.DB.prepare("INSERT INTO isolated_completion_marker(done) VALUES(1)").run())
  )});
 }
};
