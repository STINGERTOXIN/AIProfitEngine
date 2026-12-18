import test from 'node:test';
import assert from 'node:assert/strict';
import { openPilotOrder, applyPilotFact, withinPaidTerm } from '../lib/founding-pilot-order.mjs';

const ids = { businessId: 41, orderId: 'order_A', checkoutId: 'session_A' };
const pending = openPilotOrder({ ...ids, createdAt: 100 });
const settled = { ...ids, amountMinor: 3900, currency: 'USD', eventId: 'e1', at: 110, kind: 'settled' };
const paid = applyPilotFact(pending, settled, 120);
const apply = (order, kind) => applyPilotFact(order, { ...settled, eventId: 'e2', kind, at: 115 }, 120);

test('one prepaid term, no checkout-only eligibility, exact expiry and business scope', () => {
  assert.equal(withinPaidTerm(pending, 41, 110), false);
  assert.equal(withinPaidTerm(paid, 42, 110), false);
  assert.equal(withinPaidTerm(paid, 41, 109), false);
  assert.equal(withinPaidTerm(paid, 41, 110), true);
  assert.equal(withinPaidTerm(paid, 41, 110 + 30 * 86400), false);
});

test('rejects misbound, malformed or unrecognized facts without recording them', () => {
  for (const patch of [{ businessId: 42 }, { amountMinor: 39 }, { currency: 'EUR' },
    { orderId: 'order_B' }, { checkoutId: 'session_B' }, { kind: 'redirect' },
    { at: 99 }, { at: 121 }, { eventId: '' }]) {
    assert.throws(() => applyPilotFact(pending, { ...settled, ...patch }, 120), TypeError);
  }
  assert.deepEqual(pending.receipts, []);
});

test('replay cannot extend the term and conflicting event IDs fail', () => {
  assert.equal(applyPilotFact(paid, settled, 130), paid);
  assert.throws(() => applyPilotFact(paid, { ...settled, at: 111 }, 130), /Conflicting/);
  assert.equal(apply(paid, 'settled').status, 'review');
});

test('refund, dispute, cancellation or failure cannot be undone by delayed settlement', () => {
  for (const kind of ['refunded', 'disputed', 'canceled', 'failed']) {
    const late = applyPilotFact(apply(pending, kind), settled, 120);
    assert.equal(withinPaidTerm(late, 41, 120), false);
    assert.equal(withinPaidTerm(apply(paid, kind), 41, 120), false);
  }
});
