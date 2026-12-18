// Offline Orders v2 shapes only. No HTTP, signature verification or access grants.
// The adapter must authenticate all inputs independently before reconciliation.
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,127}$/.test(id);
const priceMatches = amount => amount?.currency_code === 'USD' && amount.value === '39.00';

export function sandboxOrderBody(orderId) {
  if (!validId(orderId)) throw new TypeError('Invalid pilot reference');
  return {
    intent: 'CAPTURE',
    purchase_units: [{
      custom_id: orderId,
      amount: { currency_code: 'USD', value: '39.00' }
    }]
  };
}

// Preconditions: trusted local order and merchant, independently retrieved sandbox
// order snapshot and signature-verified event. Never pass browser-supplied data.
export function sandboxCaptureFact({ order, merchantId, event, snapshot }) {
  const unit = snapshot?.purchase_units?.[0];
  const payments = unit?.payments;
  const capture = payments?.captures?.[0];
  const resource = event?.resource;
  if (!validId(merchantId) || !validId(order?.orderId) || !validId(order.checkoutId) ||
      order.amountMinor !== 3900 || order.currency !== 'USD' ||
      snapshot?.id !== order.checkoutId || snapshot.intent !== 'CAPTURE' ||
      snapshot.status !== 'COMPLETED' || !Array.isArray(snapshot.purchase_units) ||
      snapshot.purchase_units.length !== 1 || unit?.custom_id !== order.orderId ||
      unit.payee?.merchant_id !== merchantId || !priceMatches(unit.amount) ||
      !Array.isArray(payments?.captures) || payments.captures.length !== 1 ||
      (payments.refunds !== undefined && (!Array.isArray(payments.refunds) || payments.refunds.length)) ||
      !validId(capture?.id) || capture.status !== 'COMPLETED' || !priceMatches(capture.amount) ||
      capture.final_capture !== true || !validId(event?.id) ||
      event.event_type !== 'PAYMENT.CAPTURE.COMPLETED' || event.resource_type !== 'capture' ||
      resource?.id !== capture.id || resource.status !== 'COMPLETED' ||
      resource.final_capture !== true || !priceMatches(resource.amount) ||
      resource.supplementary_data?.related_ids?.order_id !== order.checkoutId ||
      (resource.payee !== undefined && resource.payee?.merchant_id !== merchantId) ||
      (resource.custom_id !== undefined && resource.custom_id !== order.orderId)) {
    throw new TypeError('Capture needs reconciliation');
  }

  const timestamp = capture.update_time;
  if (typeof timestamp !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(timestamp) ||
      !Number.isFinite(Date.parse(timestamp)) ||
      new Date(timestamp).toISOString().slice(0, 19) !== timestamp.slice(0, 19) ||
      Date.parse(resource.update_time) !== Date.parse(timestamp)) {
    throw new TypeError('Unconfirmed capture time');
  }
  return {
    businessId: order.businessId, orderId: order.orderId, checkoutId: order.checkoutId,
    amountMinor: order.amountMinor, currency: order.currency, eventId: event.id,
    kind: 'settled', at: Math.floor(Date.parse(timestamp) / 1000)
  };
}
