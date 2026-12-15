// Local Miniflare fixture only. Never deploy this worker.
export default {async fetch(request,env){
 const db=env.TEST_DB;
 await db.batch([
 db.prepare('CREATE TABLE live(tenant INTEGER,id INTEGER,PRIMARY KEY(tenant,id))'),
 db.prepare('CREATE TABLE deleted(tenant INTEGER,id INTEGER,PRIMARY KEY(tenant,id))'),
 db.prepare('INSERT INTO live VALUES(1,2),(2,1)'),
 db.prepare('INSERT INTO deleted VALUES(1,1)')
 ]);
 const rows=async()=>JSON.stringify((await db.prepare('SELECT * FROM live ORDER BY tenant,id').all()).results);
 const before=await rows();
 const remove=db.prepare('DELETE FROM live WHERE tenant=1');
 const insert=db.prepare('INSERT INTO live SELECT 1,? WHERE NOT EXISTS(SELECT 1 FROM deleted WHERE tenant=1 AND id=?)');
 let rejected=false;
 try{await db.batch([remove,insert.bind(3,3),insert.bind(3,3)]);}catch{rejected=true;}
 if(!rejected||await rows()!==before) return new Response('rollback failed',{status:500});
 await db.batch([remove,insert.bind(1,1),insert.bind(3,3)]);
 const expected=JSON.stringify([{tenant:1,id:3},{tenant:2,id:1}]);
 if(await rows()!==expected) return new Response('isolation failed',{status:500});
 return new Response('ok');
}};
