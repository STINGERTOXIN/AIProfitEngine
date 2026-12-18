// Inactive internal triage only. No route, writes, purge authorization or scheduling.
// Server must authenticate the operator, resolve scope and supply verified timeline
// and hold records. Never bind request JSON directly to these arguments.
const validId = n => Number.isSafeInteger(n) && n > 0;
const validTime = n => validId(n) && n <= 8640000000000000;

// Proposed elapsed UTC days until human review. Rights requests bypass the wait.
// null explicitly means "still open". Unknown dates require manual review.
export function retentionReview({ now, closedAt, terminatedAt, hold, rightsRequest } = {}) {
  if (hold === true) return 'hold_review';
  if (hold !== false || typeof rightsRequest !== 'boolean' || !validTime(now) ||
      [closedAt, terminatedAt].some(t => t !== null && (!validTime(t) || t > now))) {
    return 'verify_records';
  }
  if (rightsRequest) return 'rights_review';
  const due = (start, days) => start !== null && now - start >= days * 86400000;
  return due(closedAt, 90) || due(terminatedAt, 30) ? 'retention_review' : 'monitor';
}

// One statement keeps all dependency checks on the same snapshot. The old
// ledgers only carry lead_id. This requires globally unique, non-reused lead IDs.
// Suppression, provider correlation and quotas must survive any future purge.
const dependencies = `
SELECT
  CASE WHEN l.email_opt_in = 0 AND l.email_unsubscribed = 0 THEN 0 ELSE 1 END AS consent,
  EXISTS(SELECT 1 FROM ape_followup_drafts d
         WHERE d.lead_id=l.id AND d.business_id IS NOT l.business_id) AS inconsistent_owner,
  EXISTS(SELECT 1 FROM ape_followup_drafts d
         WHERE d.lead_id=l.id AND d.business_id=l.business_id) AS draft_quota,
  EXISTS(SELECT 1 FROM ape_followup_drafts d
         WHERE d.lead_id=l.id AND d.business_id=l.business_id AND d.state='pending') AS pending_generation,
  EXISTS(SELECT 1 FROM ape_followup_drafts d JOIN ape_followup_draft_reviews r ON r.draft_id=d.id
         WHERE d.lead_id=l.id AND d.business_id=l.business_id) AS immutable_review,
  EXISTS(SELECT 1 FROM ape_followup_jobs j WHERE j.lead_id=l.id) AS followup_jobs,
  EXISTS(SELECT 1 FROM ape_customer_followup_sent s WHERE s.lead_id=l.id) AS customer_ledger,
  EXISTS(SELECT 1 FROM ape_reminder_sent s WHERE s.lead_id=l.id) AS reminder_ledger
FROM ape_leads l WHERE l.business_id=? AND l.id=?`;

const flags = ['consent', 'draft_quota', 'pending_generation', 'immutable_review',
               'followup_jobs', 'customer_ledger', 'reminder_ledger'];

export async function inspectLeadDependencies(db, { businessId, leadId } = {}) {
  if (!validId(businessId) || !validId(leadId)) return { state: 'unavailable' };
  try {
    const row = await db.prepare(dependencies).bind(businessId, leadId).first();
    if (!row) return { state: 'unavailable' };
    if (row.inconsistent_owner !== 0 || flags.some(k => ![0, 1].includes(row[k]))) {
      return { state: 'verify_dependencies' };
    }
    return { state: 'manual_review', dependencies: flags.filter(k => row[k] === 1) };
  } catch {
    // Do not expose driver errors, schema details or personal data.
    return { state: 'verify_dependencies' };
  }
}
