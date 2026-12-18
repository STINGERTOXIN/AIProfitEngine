// Inactive domain model for a single prepaid term. No provider, routes, DB or access grants.
// Input facts must come from a trusted adapter after signature and order reconciliation.
const term = 30 * 86400;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const validTime = t => Number.isSafeInteger(t) && t > 0 && t <= Number.MAX_SAFE_INTEGER - term;
const events = new Set(['settled', 'failed', 'canceled', 'refunded', 'disputed']);

export function openPilotOrder({ businessId, orderId, checkoutId, createdAt }) {
  if (!Number.isSafeInteger(businessId) || businessId < 1 ||
      !validId(orderId) || !validId(checkoutId) || !validTime(createdAt)) {
    throw new TypeError('Invalid pilot order');
  }
  return { businessId, orderId, checkoutId, createdAt, amountMinor: 3900, currency: 'USD',
    status: 'pending', paidAt: null, receipts: [] };
}

export function applyPilotFact(order, fact, now) {
  const fields = ['businessId', 'orderId', 'checkoutId', 'amountMinor', 'currency'];
  if (!validTime(now) || !validTime(fact?.at) || fact.at < order.createdAt || fact.at > now ||
      !events.has(fact.kind) || !validId(fact.eventId) ||
      fields.some(key => fact[key] !== order[key])) {
    throw new TypeError('Unmatched payment fact');
  }
  const { eventId, kind, at } = fact;
  const prior = order.receipts.find(item => item.eventId === eventId);
  if (prior) {
    if (prior.kind !== kind || prior.at !== at) throw new Error('Conflicting payment fact');
    return order;
  }
  const next = { ...order, receipts: [...order.receipts, { eventId, kind, at }] };
  // A reversal arriving before settlement must still prevent access.
  if (kind === 'refunded') next.status = 'refunded';
  else if (kind === 'disputed' && order.status !== 'refunded') next.status = 'review';
  else if (order.status === 'pending') {
    next.status = kind;
    if (kind === 'settled') next.paidAt = at;
  } else if (kind === 'settled' && ['canceled', 'failed'].includes(order.status)) {
    next.status = 'review';
  } else if (order.status === 'settled' && (kind !== 'settled' || at !== order.paidAt)) {
    next.status = 'review';
  }
  return next;
}

// Billing eligibility is only one prerequisite. Never use this predicate as authorization.
export function withinPaidTerm(order, businessId, now) {
  return order.businessId === businessId && order.status === 'settled' &&
    validTime(order.paidAt) && validTime(now) && order.paidAt <= now && now < order.paidAt + term;
}
