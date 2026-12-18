import {sandboxOrderBody} from '../lib/paypal-sandbox.mjs';
import {openPilotOrder} from '../lib/founding-pilot-order.mjs';
export const now = Date.parse('2026-12-01T00:00:00Z') / 1000;

export function fixture() {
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
