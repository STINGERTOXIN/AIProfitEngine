import test from 'node:test';
import assert from 'node:assert/strict';
import { sandboxOrderBody, sandboxCaptureFact } from '../lib/paypal-sandbox.mjs';
import { openPilotOrder, applyPilotFact, withinPaidTerm } from '../lib/founding-pilot-order.mjs';

const now = Date.parse('2026-12-01T00:00:00Z') / 1000;

function fixture() {
  const merchantId = 'SYNTHETIC';
  const order = openPilotOrder({ businessId: 2, orderId: 'local_1', checkoutId: 'PP1', createdAt: now - 60 });
  const snapshot = { ...sandboxOrderBody(order.orderId), id: order.checkoutId, status: 'COMPLETED' };
  const capture = { id: 'CAP1', status: 'COMPLETED', final_capture: true,
    amount: { currency_code: 'USD', value: '39.00' }, update_time: '2026-12-01T00:00:00Z' };
  const unit = snapshot.purchase_units[0];
  unit.payee = { merchant_id: merchantId };
  unit.payments = { captures: [capture] };
  const event = { id: 'WH-1', event_type: 'PAYMENT.CAPTURE.COMPLETED', resource_type: 'capture',
    resource: { ...structuredClone(capture), supplementary_data: { related_ids: { order_id: order.checkoutId } } } };
  return { order, merchantId, event, snapshot, capture, unit };
}

test('fixed pilot price and opaque reference, no automatic renewal or personal data', () => {
  assert.deepEqual(sandboxOrderBody('local_1'), { intent: 'CAPTURE', purchase_units: [
    { custom_id: 'local_1', amount: { currency_code: 'USD', value: '39.00' } }
  ] });
  assert.throws(() => sandboxOrderBody('example@test.invalid'));
});

test('completed capture maps to a single fixed term even on delayed webhook replay', () => {
  const input = fixture();
  const fact = sandboxCaptureFact(input);
  const paid = applyPilotFact(input.order, fact, now + 20);
  assert.equal(paid.paidAt, now);
  assert.equal(withinPaidTerm(paid, 2, now + 20), true);
  assert.equal(applyPilotFact(paid, sandboxCaptureFact(input), now + 40), paid);
});

test('invalid or ambiguous evidence never produces a settlement fact', () => {
  for (const change of [
    x => x.event.event_type = 'CHECKOUT.ORDER.APPROVED',
    x => x.event.resource.status = 'PENDING',
    x => x.event.resource.payee = { merchant_id: 'OTHER' },
    x => x.event.resource.amount.value = '79.00',
    x => x.event.resource.supplementary_data.related_ids.order_id = 'OTHER',
    x => x.event.resource.id = 'CAP2',
    x => x.snapshot.id = 'OTHER',
    x => x.snapshot.purchase_units.push(x.unit),
    x => x.unit.payee.merchant_id = 'OTHER',
    x => x.unit.custom_id = 'other',
    x => x.unit.amount.currency_code = 'EUR',
    x => x.unit.payments.captures.push(x.capture),
    x => x.unit.payments.refunds = [{ id: 'RF1' }],
    x => x.capture.status = 'REFUNDED',
    x => x.capture.final_capture = false,
    x => x.capture.amount.value = '38.99',
    x => x.capture.update_time = 'invalid',
    x => x.event.resource.update_time = '2026-12-01T00:00:30Z'
  ]) {
    const input = fixture();
    change(input);
    assert.throws(() => sandboxCaptureFact(input), TypeError, change.toString());
  }
});
