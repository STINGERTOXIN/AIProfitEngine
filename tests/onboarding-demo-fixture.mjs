import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {dispatchInvitation} from '../lib/shared-invitation-dispatch.mjs';

function localDatabase(sql,split) {
  for (const file of [
    'tests/phase11c-d1/schema.sql',
    'docs/phase8-onboarding-foundation.sql', 'docs/phase8-invitation-recovery.sql',
    'docs/phase8-customer-sessions.sql', 'docs/phase8-login-rate-limits.sql'
  ]) sql.exec(readFileSync(new URL('../'+file, import.meta.url), 'utf8'));
  sql.exec(`
    INSERT INTO ape_businesses(id,business_name,contact_email,status)
    VALUES(9001,'Demo Repairs','owner@example.invalid','approved'),
          (9002,'Other Business','other@example.invalid','approved');
    CREATE TABLE ape_leads(id INTEGER PRIMARY KEY,business_id INTEGER REFERENCES ape_businesses(id),
      customer_name TEXT,customer_email TEXT,inquiry TEXT,status TEXT,contact TEXT,notes TEXT,
      follow_up_date TEXT,created_at TEXT,updated_at TEXT,email_opt_in INTEGER,email_unsubscribed INTEGER);
    INSERT INTO ape_leads(id,business_id,customer_name,status) VALUES(1,9002,'Other lead','new');
  `);
  for (const file of ['phase9b-drafts',split?'../tests/review-erasure-fixture':'phase9c-draft-reviews']) {
    sql.exec(readFileSync(new URL('../migrations/'+file+'.sql', import.meta.url), 'utf8'));
  }

  // Execute handler SQL, including RETURNING rows and changes() in the same transaction.
  return {
    prepare(query) {
      const stmt=sql.prepare(query);
      return {bind(...args) {
        return {
          first:()=>stmt.get(...args) ?? null,
          all:()=>({results:stmt.all(...args)}),
          run:()=>({meta:stmt.run(...args)}),
          execute() {
            const results=stmt.all(...args);
            return {success:true,results,meta:sql.prepare('SELECT changes() AS changes').get()};
          }
        };
      }};
    },
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const result=statements.map(s=>s.execute());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

export function demoFixture(t,split=false) {
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  const DB=localDatabase(sql,split);
  const email='owner@example.invalid';
  // The login handler requires an exact allowed origin even for in-process requests.
  const origin='https://phase9c-draft-review-2026121.aiprofitengine.pages.dev';
  const inbox=[], prompts=[];
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    inbox.push({url,body:JSON.parse(options.body)});
    return new Response(null,{status:200});
  });
  const env={
    DB, ONBOARDING_ENABLED:'true', ONBOARDING_ORIGIN:origin, CUSTOMER_PREVIEW_LOGIN_ENABLED:'true',
    CUSTOMER_LOGIN_ENABLED:'true', CUSTOMER_LEADS_ENABLED:'true', CUSTOMER_DRAFTS_ENABLED:'true',
    CUSTOMER_DRAFTS_PILOT_BUSINESS_ID:'9001', CUSTOMER_DRAFT_REVIEW_ENABLED:'true',
    LOGIN_RATE_LIMIT_SECRET:'a'.repeat(64), RESEND_API_KEY:'synthetic-only',
    RESEND_FROM_EMAIL:'demo@example.invalid',
    AI:{async run(model,input) {
      prompts.push(input);
      return {choices:[{message:{content:'Would you like to schedule a repair estimate?'}}]};
    }}
  };
  const invites=[];
  const invite=()=>dispatchInvitation({
    DB, SHARED_INVITATIONS_ENABLED:'true',ONBOARDING_ENABLED:'true',AUTO_INVITATIONS_ENABLED:'true',
    ONBOARDING_ORIGIN:'https://aiprofitengine.ai',ONBOARDING_ALLOWED_APPLICATION_ID:'9001',
    REPLACEMENT_INVITATION_ENABLED:'false',REPLACEMENT_RETRY_ENABLED:'false'
  },{app:9001,action:'direct',requestOrigin:'https://aiprofitengine.ai'},{
    authorize:async recipient=>recipient.email===email,
    transport:async message=>{invites.push(message);return {sent:true};}
  });
  return {sql,env,origin,email,inbox,prompts,invites,invite};
}
