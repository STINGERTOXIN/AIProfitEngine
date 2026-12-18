// Isolated sandbox only. No HTTP, credentials, checkout, refunds or authorization.
// Each database belongs to one sandbox merchant. Only trusted server callers
// supply authenticated scope, policy versions and independently reconciled facts.
import {openPilotOrder, applyPilotFact} from './founding-pilot-order.mjs';
import {sandboxCaptureFact} from './paypal-sandbox.mjs';

const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,127}$/.test(value);

export async function registerPilot(db, orderInput, assent) {
  const order = openPilotOrder(orderInput);
  if (assent?.accepted !== true || assent.businessId !== order.businessId ||
      assent.amountMinor !== 3900 || assent.currency !== 'USD' || assent.recurring !== false ||
      ![assent.terms,assent.privacy,assent.refund,orderInput.merchantId,
        order.orderId,order.checkoutId].every(id)) throw new TypeError('Review pilot agreement');
  const r = await db.prepare(`INSERT INTO pilot_orders
    (order_id,checkout_id,business_id,merchant_id,created_at,terms_version,privacy_version,refund_version)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`).bind(
      order.orderId,order.checkoutId,order.businessId,orderInput.merchantId,order.createdAt,
      assent.terms,assent.privacy,assent.refund).run();
  return r.meta.changes === 1 ? 'registered' : 'review_required';
}

async function boundOrder(db, ref) {
  if (!id(ref?.orderId) || !id(ref?.merchantId) || !Number.isSafeInteger(ref?.businessId)) return null;
  return db.prepare(`SELECT order_id AS orderId, checkout_id AS checkoutId,
    business_id AS businessId, created_at AS createdAt, held FROM pilot_orders
    WHERE order_id=? AND merchant_id=? AND business_id=?`)
    .bind(ref.orderId,ref.merchantId,ref.businessId).first();
}

// Receipt admission, conflict quarantine and outcome read share a D1 transaction.
// A conflicting ID holds both orders. Distinct settlement timestamps cannot
// restart an existing term. Refund/dispute evidence may arrive before settlement.
async function record(db, order, fact, captureId, now) {
  if (!id(captureId)) throw new TypeError('Invalid capture');
  applyPilotFact(order,fact,now); // Validate identity, fixed amount, chronology and event kind.
  const {orderId,eventId,kind,at}=fact;
  const [hold,insert,summary]=await db.batch([
    db.prepare(`WITH conflicts AS (
      SELECT order_id FROM pilot_receipts WHERE
        (event_id=? AND (order_id<>? OR capture_id<>? OR kind<>? OR occurred_at<>?))
        OR (capture_id=? AND order_id<>?)
        OR (order_id=? AND (capture_id<>? OR (kind='settled' AND ?='settled' AND occurred_at<>?)))
    ) UPDATE pilot_orders SET held=1
      WHERE order_id IN (SELECT order_id FROM conflicts)
         OR (order_id=? AND EXISTS(SELECT 1 FROM conflicts))`)
      .bind(eventId,orderId,captureId,kind,at,captureId,orderId,orderId,captureId,kind,at,orderId),
    db.prepare(`INSERT INTO pilot_receipts(event_id,order_id,capture_id,kind,occurred_at)
      SELECT ?,order_id,?,?,? FROM pilot_orders WHERE order_id=? AND held=0
      ON CONFLICT(event_id) DO NOTHING`).bind(eventId,captureId,kind,at,orderId),
    db.prepare(`SELECT held,
      (SELECT min(occurred_at) FROM pilot_receipts WHERE order_id=o.order_id AND kind='settled') paidAt,
      EXISTS(SELECT 1 FROM pilot_receipts WHERE order_id=o.order_id AND kind='refunded') refunded,
      EXISTS(SELECT 1 FROM pilot_receipts WHERE order_id=o.order_id AND kind='disputed') disputed
      FROM pilot_orders o WHERE order_id=?`).bind(orderId)
  ]);
  const row=summary.results[0];
  if (!hold.success || !insert.success || !summary.success || row?.held !== 0) return 'review_required';
  if (row.refunded) return 'refunded';
  if (row.disputed) return 'review_required';
  if (row.paidAt == null) return 'review_required';
  return insert.meta.changes === 1 ? 'recorded' : 'duplicate';
}

async function quarantine(db, orderId) {
  try {
    await db.prepare('UPDATE pilot_orders SET held=1 WHERE order_id=?').bind(orderId).run();
  } catch { return 'storage_unknown'; }
  return 'review_required';
}

// The trusted verifier supplies the exact authenticated event. No caller boolean
// or browser-provided snapshot can substitute for these independent operations.
export async function reconcileCapture(db, ref, {verify,lookup,now}={}) {
  if (typeof verify !== 'function' || typeof lookup !== 'function') return 'blocked';
  let event;
  try { event=await verify(); } catch { return 'blocked'; }
  if (!event || event.event_type !== 'PAYMENT.CAPTURE.COMPLETED') return 'blocked';
  try {
    const row=await boundOrder(db,ref);
    if (!row || row.held) return 'review_required';
    const order=openPilotOrder(row);
    let fact;
    try {
      const snapshot=await lookup(order.checkoutId);
      fact=sandboxCaptureFact({order,merchantId:ref.merchantId,event,snapshot});
      applyPilotFact(order,fact,now);
    } catch { return quarantine(db,row.orderId); }
    return await record(db,order,fact,event.resource.id,now);
  } catch { return 'storage_unknown'; }
}

// Internal input only after independent full-refund or dispute reconciliation.
// This records facts and never initiates a provider operation.
export async function recordReversal(db,ref,fact,captureId,now) {
  if (!['refunded','disputed'].includes(fact?.kind)) return 'blocked';
  try {
    const row=await boundOrder(db,ref);
    if (!row || row.held) return 'review_required';
    const order=openPilotOrder(row);
    try {
      if (!id(captureId)) throw new TypeError();
      applyPilotFact(order,fact,now);
    } catch { return quarantine(db,row.orderId); }
    return await record(db,order,fact,captureId,now);
  } catch { return 'storage_unknown'; }
}
