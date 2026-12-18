# Offline customer demonstration

From the repository root with Node 22.13+ run

```sh
node --test tests/onboarding-demo.test.mjs
```

The command builds a fresh in-memory SQLite database and runs the inactive shared invitation service and the customer API handlers in one process. No service startup, accounts, external dependencies, credentials or environment configuration are needed. The preview origin is a string used in constructed Request objects to exercise the existing origin checks. All fetch calls are intercepted. The handler message `provider_accepted` refers only to an in-memory fake login inbox. No external provider receives requests.

## Walkthrough for Kit

1. Start with an approved fictional business, Demo Repairs. One invitation reaches the fake transport. A duplicate issuance and a second activation using the same token are rejected.
2. Observe that the account requires sign-in. Exchange a captured synthetic login link for a secure session and confirm the link cannot be reused.
3. Add a lead. The portal API lists only the customer's lead. A draft lookup for a different business's lead returns 404.
4. Use a generic topic to generate a deterministic local draft. Confirm fixture contact details and raw inquiry text stay out of the model input. Save, approve and read the review history. Approval produces no follow-up email.
5. Log out and replay the old cookie. Both the account and lead endpoints must return 401.

Expect two passing handler tests, one against the existing schema and one against the isolated split store with content erasure. A failed assertion exits nonzero. Rerun to start over. The fixture is destroyed after each run.

## Offline browser walkthrough

To exercise the actual pages, client scripts and customer handlers together, use the cloud environment's Node Playwright and Chromium packages. The browser command requires Playwright resolvable from Node and either Chromium at `/usr/bin/chromium` or Playwright's installed Chromium. This opt-in test starts no server and downloads nothing.

```sh
node --test tests/onboarding-browser-demo.mjs tests/onboarding-demo.test.mjs
```

Expect five passing journeys, two handler checks and three Chromium runs. Headless Chromium opens a fresh offline context with service workers blocked and host resolution disabled. The test intercepts the allowlisted preview origin, serves files from the checkout and forwards browser requests directly to handlers backed by the shared synthetic fixture. Unrecognized requests are aborted. The invitation dispatcher and login handler use their required origin strings in memory. No production bindings are read.

The browser confirms activation, requests a login link, signs in and adds one fictional lead. After generating a simulated draft, it clicks **View saved drafts** to open review controls, saves and approves the message and verifies approval survives a page reload. Signing out clears the session cookie and a reload shows the sign-in requirement.

Both journeys seed administrator approval. Deployed routing and bindings, distributed D1 ownership, actual mail delivery, live AI and billing remain outside this demonstration.

The browser harness first tests the existing dashboard, then injects a practice guide at desktop (1280px) and phone (390px) widths. The guide fills a fictional example only after a click on an empty form. The customer still controls submission, generation and approval. It flags unsaved edits and distinguishes approval from sending. It disappears on sign-out. It has no deployed import. Set APE_DEMO_SCREENSHOT_DIR to an existing private directory outside the checkout to capture both fictional first-session screens.
