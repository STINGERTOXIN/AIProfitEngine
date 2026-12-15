import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

test('existing draft schema blocks ordinary erasure; tenant records remain intact',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(`PRAGMA foreign_keys=ON;
   CREATE TABLE ape_businesses(id INTEGER PRIMARY KEY);
   CREATE TABLE ape_customer_accounts(id INTEGER PRIMARY KEY,application_id INTEGER REFERENCES ape_businesses(id));
   CREATE TABLE ape_leads(id INTEGER PRIMARY KEY,business_id INTEGER REFERENCES ape_businesses(id),customer_name TEXT);
   INSERT INTO ape_businesses VALUES(1),(2);
   INSERT INTO ape_customer_accounts VALUES(11,1),(22,2);
   INSERT INTO ape_leads VALUES(101,1,'Fictional A'),(202,2,'Fictional B');`);
  for(const file of ['phase9b-drafts.sql','phase9c-draft-reviews.sql'])
   db.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
  db.exec(`INSERT INTO ape_followup_drafts(id,business_id,lead_id,day,state,draft) VALUES
   (1001,1,101,'2026-01-01','ready','Fictional A draft'),
   (2002,2,202,'2026-01-01','ready','Fictional B draft');
   INSERT INTO ape_followup_draft_reviews(draft_id,revision,actor_account_id,action,subject,body) VALUES
   (1001,1,11,'save','A','Fictional A body'),(2002,1,22,'save','B','Fictional B body');`);
  const snapshot=()=>JSON.stringify(['ape_leads','ape_followup_drafts','ape_followup_draft_reviews'].map(t=>db.prepare('SELECT * FROM '+t+' ORDER BY 1').all()));
  const before=snapshot();
  assert.throws(()=>db.exec('DELETE FROM ape_followup_draft_reviews WHERE draft_id=1001'),/Immutable draft review/);
  assert.throws(()=>db.exec("UPDATE ape_followup_draft_reviews SET body='redacted' WHERE draft_id=1001"),/Immutable draft review/);
  assert.throws(()=>db.exec('DELETE FROM ape_followup_drafts WHERE id=1001'),/FOREIGN KEY/);
  assert.throws(()=>db.exec('DELETE FROM ape_leads WHERE id=101'),/FOREIGN KEY/);
  assert.equal(snapshot(),before);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{db.close();}
});
