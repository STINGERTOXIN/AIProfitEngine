// Inactive internal candidate. No production caller or schema. Only for a verified
// split-content store with the atomic receipt trigger in the isolated fixture.
// A trusted operator service must derive scope and authorize each request.
// Never expose the grant or pass a browser-supplied context to this function.
const eligible = `
  INSERT INTO review_erasure_receipts(case_id,business_id,lead_id)
  SELECT g.case_id,g.business_id,g.lead_id
  FROM review_erasure_grants g
  JOIN ape_leads l ON l.id=g.lead_id AND l.business_id=g.business_id
  WHERE g.case_id=? AND g.business_id=? AND g.lead_id=?
    AND NOT EXISTS (SELECT 1 FROM sqlite_schema WHERE name='ape_followup_draft_reviews')
    AND EXISTS (SELECT 1 FROM sqlite_schema WHERE type='trigger'
      AND name='scrub_review_content' AND tbl_name='review_erasure_receipts')
    AND g.expires_at>unixepoch() AND g.authorized=1
    AND g.hold=0 AND g.writers_drained=1
    AND NOT EXISTS (SELECT 1 FROM ape_followup_drafts d
      WHERE d.lead_id=l.id AND (d.business_id IS NOT l.business_id OR d.state='pending'))
    AND NOT EXISTS (SELECT 1 FROM ape_followup_drafts d
      JOIN review_events e ON e.draft_id=d.id
      LEFT JOIN ape_customer_accounts a ON a.id=e.actor_account_id
      WHERE d.lead_id=l.id AND a.application_id IS NOT l.business_id)
    AND NOT EXISTS (SELECT 1 FROM review_erasure_receipts r
      WHERE r.case_id=g.case_id OR (r.business_id=g.business_id AND r.lead_id=g.lead_id))
  RETURNING case_id`;

const verified = `
  SELECT 1 AS complete FROM review_erasure_receipts r
  WHERE r.case_id=? AND r.business_id=? AND r.lead_id=?
    AND NOT EXISTS (SELECT 1 FROM ape_followup_drafts d
      WHERE d.lead_id=r.lead_id AND (d.business_id IS NOT r.business_id
        OR d.draft IS NOT NULL OR d.state!='failed'
        OR EXISTS (SELECT 1 FROM review_payloads p WHERE p.draft_id=d.id)))`;

export async function eraseReviewContent(db, scope) {
  if (scope?.authorized !== true || typeof scope.caseId !== 'string' ||
      !/^[0-9a-f]{32}$/.test(scope.caseId) ||
      ![scope.businessId, scope.leadId].every(n => Number.isSafeInteger(n) && n > 0)) {
    return 'blocked';
  }
  const args = [scope.caseId, scope.businessId, scope.leadId];
  try {
    const [receipt, check] = await db.batch([eligible, verified].map(sql => db.prepare(sql).bind(...args)));
    if (!receipt.success || !check.success) return 'review_required';
    if (check.results[0]?.complete === 1) {
      return receipt.results[0]?.case_id === scope.caseId ? 'erased' : 'already_erased';
    }
    return receipt.results.length === 0 ? 'blocked' : 'review_required';
  } catch {
    // Reconcile indeterminate commits using the same case ID. No automatic retry.
    return 'review_required';
  }
}
