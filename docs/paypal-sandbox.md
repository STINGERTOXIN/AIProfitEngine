# PayPal sandbox plan, offline only

Run `node --test tests/founding-pilot-order.test.mjs tests/paypal-sandbox.test.mjs`. The mapper in `lib/paypal-sandbox.mjs` exercises synthetic Orders v2 shapes only. No sandbox request has been made. Exact fields and event timing still need provider verification.

| Future approved adapter step | Required evidence |
| --- | --- |
| Create a PayPal sandbox order | Use only the sandbox host `api-m.sandbox.paypal.com`. Send the body from `sandboxOrderBody` to `POST /v2/checkout/orders` with a server-created opaque local reference and a unique persisted PayPal-Request-Id. Bind the returned ID as checkoutId before redirecting to provider approval. |
| Capture once | Verify the signed-in purchaser and binding on return. Approval alone is insufficient. Use a distinct stable PayPal-Request-Id for `POST /v2/checkout/orders/{id}/capture`. On timeout reconcile by reading the order. Never issue a second independent capture. |
| Authenticate notification | Before mapping, require successful PayPal transmission verification against the pinned sandbox webhook ID using the sandbox verification API, expected headers, exact event and freshness policy. Never retrieve arbitrary sender-provided certificate URLs. Keep business identity and expected merchant ID server-side. |
| Reconcile | Read `GET /v2/checkout/orders/{id}` independently. Compare the single final completed capture against the authenticated PAYMENT.CAPTURE.COMPLETED event. Persist its capture ID uniquely with the receipt and apply the returned fact to the bound order in one transaction. Hold on missing or mismatched data. |
| Reverse and reconcile | Pause paid actions on a verified dispute, reversal, refund or inconsistent settlement. Reconcile by capture ID before recording a refund or dispute fact. Partial refunds need manual review. No automated refunds or retry charges. |

The mapper cannot authenticate a webhook or distinguish fabricated payloads from genuine PayPal records. Never expose it as an HTTP handler. A future separately approved sandbox adapter must verify signature rejection, correct account and mode, test buyer and seller isolation, failed capture, refund and replay behavior. Use a separate managed sandbox with no production credentials. Keep all tokens, payloads and customer data out of source control, logs and the offline development environment.
