// Disposable local fixture. Never deploy. No production runtime or external requests.
export default {async fetch(request,env){
 const db=env.TEST_DB;
 const {op,app,nonce,email,hash,statements,now=0}=await request.json();
 let result;
 if(op==='init'){
   await db.batch(statements.map(sql=>db.prepare(sql)));
   result=true;
 }else if(op==='attempt'){
   // "preparing" is transaction-local; no claim can remain in that state after a successful batch.
   const owns="EXISTS(SELECT 1 FROM proposed_claim c WHERE c.app=? AND c.nonce=? AND c.state='preparing')";
   const results=await db.batch([
     db.prepare(`INSERT INTO proposed_claim SELECT b.id,?,'preparing',? FROM ape_businesses b
       WHERE b.id=? AND b.status='approved' AND lower(trim(b.contact_email))=lower(trim(?))
       AND NOT EXISTS(SELECT 1 FROM legacy WHERE app=b.id)
       AND NOT EXISTS(SELECT 1 FROM ape_customer_accounts a WHERE a.application_id=b.id AND (a.status!='invited' OR lower(trim(a.email))!=lower(trim(b.contact_email))))
       ON CONFLICT(app) DO NOTHING`).bind(nonce,now+10,app,email),
     db.prepare("INSERT INTO ape_customer_accounts(application_id,email) SELECT id,contact_email FROM ape_businesses WHERE id=? AND "+owns+" ON CONFLICT(application_id) DO NOTHING").bind(app,app,nonce),
     db.prepare("UPDATE ape_activation_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE account_id=(SELECT id FROM ape_customer_accounts WHERE application_id=?) AND consumed_at IS NULL AND revoked_at IS NULL AND "+owns).bind(app,app,nonce),
     db.prepare("INSERT INTO ape_activation_tokens(token_hash,account_id,expires_at) SELECT ?,id,999 FROM ape_customer_accounts WHERE application_id=? AND "+owns).bind(hash,app,app,nonce),
     db.prepare("UPDATE proposed_claim SET state='intent' WHERE app=? AND nonce=? AND state='preparing'").bind(app,nonce)
   ]);
   result=results[0].meta.changes===1&&results[3].meta.changes===1&&results[4].meta.changes===1;
 }else if(op==='snapshot'){
   result={
     claims:(await db.prepare('SELECT * FROM proposed_claim ORDER BY app').all()).results,
     accounts:(await db.prepare('SELECT * FROM ape_customer_accounts ORDER BY id').all()).results,
     tokens:(await db.prepare('SELECT * FROM ape_activation_tokens ORDER BY token_hash').all()).results
   };
 }else if(op==='recover'){
   result=(await db.prepare("UPDATE proposed_claim SET state='review' WHERE state='intent' AND expires<=?").bind(now).run()).meta.changes;
 }else if(op==='drop-legacy'){
   await db.prepare('DROP TABLE legacy').run();result=true;
 }else return new Response('unknown',{status:400});
 return Response.json(result);
}};
