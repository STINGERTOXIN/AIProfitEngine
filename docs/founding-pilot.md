# A.P.E. founding customer proposal

Internal draft for Kit and the owner. No enrollment, quote, charge, activation or provider connection is authorized. Use fictional data in demonstrations. Do not publish the offer until the launch conditions below are verified.

## Proposed customer offer

**USD 39 once for 30 days, one business and one operator.** The term starts at confirmed payment. No setup fee, automatic renewal, card storage by A.P.E. or automatic follow-up delivery. Show applicable tax and the full total before checkout.

Bring an inquiry you have permission to handle. Organize it in your private lead workspace, prepare a follow-up draft from a non-identifying summary, edit the wording and save an approved version. You choose whether to copy it and contact the person through your own channels. You remain responsible for accuracy and permission to contact them. No sales or response rate is guaranteed.

- Includes one guided 20-minute setup and a check-in after seven days. Contact hello@aiprofitengine.ai for support, cancellation or privacy requests. Proposed first reply within two business days.
- Draft generation is limited to five attempts per UTC day, one per lead per day, including failures. Exclude personal, sensitive and confidential information from prompts. No purchased lists or bulk campaigns.
- Cancel before payment by abandoning checkout. After payment, request a full refund within seven days. A refund ends paid access. After seven days the term ends automatically on day 30, with no further charge. Offer a full refund if we cannot provide the agreed service. Mandatory consumer rights prevail.
- At expiry paid features stop. Seek a copy or deletion through support under the agreed privacy terms. Access expiry alone does not erase data. Another term requires a new agreement.

## How to decide whether to launch

Start with a single owner-approved service business that already receives inquiries. Demonstrate a fictional inquiry before seeking payment. Require the customer to complete sign-in, find the lead, review the draft and sign out independently. Ask whether the workflow saves enough time to justify USD 39. Record counts and feedback without copying lead content. At day seven review drafts used, support time, failed sign-ins and willingness to buy a second term. Do not expand automatically.

USD 39 is a pricing hypothesis. Estimate contribution as price less included taxes, provider fees, AI usage, refunds and operator time. For example, at an internal USD 30/hour valuation, 30 minutes of total support uses USD 15, leaving USD 24 before other costs. Confirm local currency, tax treatment, support capacity, provider costs and free-tier limits. Owner approval is required for any spend.

Before taking money, obtain approval for terms, privacy and processing policy, refund execution, support mailbox and response capacity. Prove safe invitation delivery, access isolation and revocation, erasure and restoration, and quota enforcement. Require separate explicit approvals for pilot expansion, real data, email, AI, production changes and payment activation. If AI cannot be approved, withhold this offer or agree a revised scope and price first.

## Inactive payment design

The pure model in `lib/founding-pilot-order.mjs` has no caller in the product. Run `node --test tests/founding-pilot-order.test.mjs` on Node 22. Tests inject normalized synthetic facts only. No keys, payment SDK, webhook endpoint, entitlement middleware or database changes are included.

1. **Prepare the order.** After customer authentication, same-origin request checks and owner allowlisting, derive the approved business on the server. Verify onboarding readiness. Bind one immutable order to the business, offer version, agreed terms, currency, amount and a single provider-hosted checkout. Use an idempotency key and enforce one outstanding purchase per business. Deny a second term while one is active. Store no card information. Do not assume the early account-based `ape_billing` table matches the deployed business schema.
2. **Confirm settlement.** Ignore success redirects for access. Require the provider's verified signature on the bounded raw webhook body, freshness, expected environment and merchant. Reconcile the authoritative checkout, customer, payment reference, line item, tax and total. The model uses a fixed 3900-cent base price and Unix seconds. Map only verified full settlement to `settled`. Use a stable provider settlement time. A checkout start or incomplete payment never counts. Treat cancellation and failure as terminal checkout events, not individual card declines.
3. **Persist atomically.** Uniquely index provider, merchant, mode and event ID globally. In one database transaction record the minimal event receipt, compare the order revision and update status and term. On contention reload and recompute. Return success only after durable commit. Duplicate identical events are harmless. Quarantine conflicting IDs, mismatches, partial refunds and unknown settlements for manual reconciliation and hold paid operations. The pure reducer models a single order. The adapter must implement global deduplication, durable holds and bounded receipt retention.
4. **Check access on every operation.** Combine the exact business and paid window with active session, account, approved business, tenant isolation, consent, feature flags, quotas and owner authorization. Payment alone never invites or grants access. On expiry, dispute, refund or hold, stop paid actions and preserve privacy support. Never automatically renew, retry a charge or email a receipt. Reconcile ambiguous results with the provider before further action. Require review of a provider's automatic receipt behavior before activation.
5. **Release separately.** Verify signature rejection, duplicate delivery, concurrent order creation, lost acknowledgments, tax reconciliation, cancellation, receipt/invoice handling, refund and expiry in an approved sandbox before activation. Define a shutdown that blocks new orders while preserving reconciliation and refund support. Obtain approval for any schema, secret binding, provider interaction or live rollout. No credentials belong in development.
