// Offline operator rehearsal only. SQLite on a disposable fixture, never a public route.
// Case references identify records, never authorize them. Times are server UTC seconds.
import {randomUUID, createHash} from 'node:crypto';
import {hashToken} from '../../lib/onboarding.mjs';

const timestamp = t => Number.isSafeInteger(t) && t > 0;
export function intake(db, kind, received, due = null) {
  if (!timestamp(received) || (due !== null && (!timestamp(due) || due < received)))
    throw new RangeError('Invalid deadline');
  const ref = randomUUID();
  db.prepare('INSERT INTO desk_cases(ref,kind,received,due) VALUES(?,?,?,?)')
    .run(ref,kind,received,due);
  return ref;
}

// Only the restricted desk can view case references. External summaries are counts.
export function monitor(db, now) {
  if (!timestamp(now)) throw new RangeError('Invalid clock');
  const counts = {unassigned:0, overdue:0, dueSoon:0, pending:0};
  for (const {due} of db.prepare("SELECT due FROM desk_cases WHERE state<>'closed'").iterate()) {
    if (due === null) counts.unassigned++;
    else if (due <= now) counts.overdue++;
    else if (due - now <= 86400) counts.dueSoon++;
    else counts.pending++;
  }
  return counts;
}

function snapshot(db, business) {
  const rows = (sql) => {
    const result = db.prepare(sql+' LIMIT 501').all(business);
    if (result.length > 500) throw Error('Scope needs manual review');
    return result;
  };
  // Workspace copy for a business owner. Never use for an individual lead's request.
  const leads=rows(`SELECT id,customer_name,customer_email,inquiry,status,contact,notes,
    follow_up_date,created_at,updated_at,email_opt_in,email_unsubscribed
    FROM ape_leads WHERE business_id=? ORDER BY id`);
  const drafts=rows(`SELECT d.id,d.lead_id,d.draft,d.created_at FROM ape_followup_drafts d
    JOIN ape_leads l ON l.id=d.lead_id AND l.business_id=d.business_id
    WHERE d.business_id=? AND d.state='ready' ORDER BY d.id`);
  const revisions=rows(`SELECT r.draft_id,r.revision,r.action,r.subject,r.body,r.created_at
    FROM review_snapshots r JOIN ape_followup_drafts d ON d.id=r.draft_id
    JOIN ape_leads l ON l.id=d.lead_id AND l.business_id=d.business_id
    WHERE d.business_id=? AND d.state='ready' ORDER BY r.draft_id,r.revision`);
  return JSON.stringify({leads,drafts,revisions});
}

const digest = value => createHash('sha256').update(value).digest('hex');
const incident = () => ({state:'blocked',signal:'scope_or_authority_review'});

// Both steps require the requester's fresh session plus a separate staff session.
// The reviewer must inspect the same candidate bytes before submitting approval.
export async function exportStep(db, {ref, customerToken, staffToken, priorDigest = null}) {
  let active=false;
  try {
    const customer=await hashToken(customerToken);
    const staff=await hashToken(staffToken);
    if (!customer || !staff || staff===customer) return incident();
    db.exec('BEGIN IMMEDIATE');
    active=true;
    const scope=db.prepare(`SELECT c.state,c.preparer,c.digest,s.principal,s.role,a.id account,b.id business
      FROM desk_cases c JOIN desk_authority v ON v.ref=c.ref
      JOIN ape_customer_sessions x ON x.account_id=v.account
      JOIN ape_customer_accounts a ON a.id=x.account_id AND a.application_id=v.business
      JOIN ape_businesses b ON b.id=a.application_id
      JOIN desk_staff s ON s.session_hash=? AND s.expires>unixepoch()
      WHERE c.ref=? AND c.kind='export' AND c.due IS NOT NULL AND c.received<=unixepoch()
        AND x.token_hash=? AND x.revoked_at IS NULL AND x.expires_at>unixepoch()
        AND a.status='active' AND b.status='approved' AND v.hold=0
        AND v.verified_until>unixepoch() AND v.mandate_until>unixepoch()
        AND (c.account IS NULL OR (c.account=a.id AND c.business=b.id))`).get(staff,ref,customer);
    if (!scope) throw Error();
    const prepare=scope.role==='prepare' && ['open','prepared'].includes(scope.state);
    const release=scope.role==='review' && scope.state==='prepared' &&
      scope.principal!==scope.preparer && scope.digest===priorDigest;
    if (!prepare && !release) throw Error();
    const content=snapshot(db,scope.business);
    const fingerprint=digest(content);
    if (release && fingerprint!==scope.digest) throw Error();
    const change=prepare
      ? db.prepare(`UPDATE desk_cases SET state='prepared',account=?,business=?,preparer=?,digest=? WHERE ref=?`)
          .run(scope.account,scope.business,scope.principal,fingerprint,ref)
      : db.prepare("UPDATE desk_cases SET state='released',reviewer=? WHERE ref=?").run(scope.principal,ref);
    if (change.changes!==1) throw Error();
    db.exec('COMMIT');
    active=false;
    // Sensitive output is restricted to this synthetic exercise. No files, emails or logs.
    return prepare ? {state:'prepared',preview:content,digest:fingerprint} : {state:'released',content};
  } catch {
    if (active) db.exec('ROLLBACK');
    return incident();
  }
}
