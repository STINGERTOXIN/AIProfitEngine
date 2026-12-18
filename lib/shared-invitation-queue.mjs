// Isolated candidate only. Not imported by any production entry point.
// Authentication, rollout allowlist and origin validation remain caller duties.
const validApp = app => Number.isSafeInteger(app) && app>0;
const validEmail = email => typeof email==='string' && email.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
const validBudget = budget => typeof budget==='string' && /^[1-5]$/.test(budget);
const eligible = `b.status='approved' AND lower(trim(b.contact_email))=lower(trim(?))
 AND NOT EXISTS(SELECT 1 FROM ape_shared_invitation_claims c WHERE c.application_id=b.id)
 AND NOT EXISTS(SELECT 1 FROM ape_replacement_invitation_ledger l WHERE l.application_id=b.id)
 AND NOT EXISTS(SELECT 1 FROM ape_replacement_invitation_retry_ledger r WHERE r.application_id=b.id)
 AND NOT EXISTS(SELECT 1 FROM ape_invitation_retry_history h WHERE h.application_id=b.id)
 AND NOT EXISTS(SELECT 1 FROM ape_customer_accounts a WHERE a.application_id=b.id
  AND (a.status!='invited' OR lower(trim(a.email))!=lower(trim(b.contact_email))))
 AND NOT EXISTS(SELECT 1 FROM ape_activation_tokens t JOIN ape_customer_accounts a ON a.id=t.account_id
  WHERE a.application_id=b.id AND t.revoked_at IS NULL AND t.consumed_at IS NULL AND t.expires_at>unixepoch())`;

// Bind admission to the reviewed mailbox. A digest is pseudonymous personal data.
// Legacy pending jobs have no digest and require separate operator review.
async function fingerprint(app, email) {
 const bytes = new TextEncoder().encode(JSON.stringify([app, email]));
 const digest = await crypto.subtle.digest('SHA-256', bytes);
 return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
}

// A new queue row and a direct shared claim exclude each other at the SQL write boundary.
// Never modify an existing job, even if failed or expired. A false result is not a retry signal.
export async function enqueueCandidate(db,{enabled,app,email}){
 if(enabled!==true||!validApp(app)||!validEmail(email))return false;
 const r=await (await admissionStatement(db,{app,email})).run();
 return r.meta.changes===1;
}

// Restrict the future shared path to first attempts. The explicit bounded setting is
// necessary but never sufficient to authorize a retry. A lost response must be reviewed.
export async function leaseCandidate(db,{enabled,app,email,budget}){
 if(enabled!==true||!validApp(app)||!validEmail(email)||!validBudget(budget))return null;
 const id=crypto.randomUUID();
 const row=await db.prepare(`UPDATE ape_invitation_delivery_jobs AS j
  SET status='processing',attempts=attempts+1,lease_id=?,lease_until=unixepoch()+300,updated_at=CURRENT_TIMESTAMP
  WHERE j.application_id=? AND j.status='pending' AND j.attempts=0 AND j.attempts<? AND j.shared_recipient_hash=?
  AND j.next_attempt_at<=unixepoch() AND j.lease_id IS NULL AND j.lease_until IS NULL
  AND EXISTS(SELECT 1 FROM ape_businesses b WHERE b.id=j.application_id AND ${eligible})
  RETURNING application_id,attempts,lease_id`).bind(id,app,Number(budget),await fingerprint(app,email),email).first();
 return row?.application_id===app&&row.attempts===1&&row.lease_id===id?{leaseId:id}:null;
}


// Build one statement for D1 batch. Approval admission must immediately follow
// the audit insert on the same connection. Recovery requires an existing invite.
export async function admissionStatement(db,{app,email,mode='standalone'}) {
 if(!validApp(app)||!validEmail(email)||!['approval','controlled','standalone'].includes(mode))
   throw new TypeError('Invalid queue admission');
 const condition = mode==='approval' ? 'AND changes()=1' :
   mode==='controlled' ? "AND EXISTS(SELECT 1 FROM ape_customer_accounts a WHERE a.application_id=b.id AND a.status='invited')" : '';
 return db.prepare(`INSERT INTO ape_invitation_delivery_jobs(application_id,shared_recipient_hash)
  SELECT b.id,? FROM ape_businesses b WHERE b.id=? AND b.contact_email=? AND ${eligible} ${condition}
  ON CONFLICT(application_id) DO NOTHING`).bind(await fingerprint(app,email),app,email,email);
}
