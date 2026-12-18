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

## Disposable settlement ledger

Run `node --test tests/pilot-ledger.test.mjs` with Node 22 and Miniflare 3.20250718.2. The SQLite-compatible schema in tests/pilot-ledger-fixture.sql creates empty local tables only. It is not a migration. No production code imports lib/pilot-ledger.mjs.

1. Register a single business, merchant and checkout after recording explicit one-time assent to the amount and versions of the terms, privacy notice and refund policy. A repeat registration requires review. This single-term model intentionally disallows another order for the business.
2. The server must verify the original signed notification and fetch a fresh provider snapshot independently. In the fixture these are injected synthetic operations. Never bind incoming JSON to the verifier, order reference or reversal inputs. Unverified evidence cannot record a settlement.
3. A D1 batch holds both affected orders on inconsistent event or capture ownership, admits a unique event and reads the outcome. Store only opaque references, timestamps and outcomes. Never store raw webhooks or workspace content here. An earlier refund or dispute remains effective after late settlement. No result grants application access.
4. For storage_unknown, withhold paid operations. Reconcile the original event ID and capture against durable records and authoritative provider history. Never initiate a second capture. For review_required, investigate the discrepancy, maintain the hold and track incoming events independently until manual resolution. The prototype does not release holds or issue refunds.

Before any provider connection, require environment isolation, a verified merchant, authenticated order binding, versioned consent evidence with actor and time, a durable incoming event queue, replay protection, signature and freshness checks, reconciliation of partial reversals, retention controls and an approved sandbox exercise. Keep automatic receipts and external side effects out of the offline test environment.
