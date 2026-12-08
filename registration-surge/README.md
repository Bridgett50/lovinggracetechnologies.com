# March registration surge candidate

**HOLD for release.** This is the free-tier candidate for free March and Vigil
tickets. Nothing is deployed. The public Attend form still uses its original
endpoint. Bus manifests and bus-captain check-in continue to use their existing
paths independently.

## Behavior

A Workers/D1 registration stores one order, even if a guest requests twelve
tickets. A single transaction checks per-event availability, honors the
idempotency key, writes the order, and updates only affected inventory rows.
Attempt, email history, and individual claim lookup use indexes. The candidate
does not query the Apps Script Ticket List on new registrations. A shared
60-submission counter is absent. The browser renders and transfers the QR
to My Tickets without email. Each ticket has a separately signed claim URL.
The claim displays issuance information. It does not perform attendee check-in.

The candidate keeps up to six tickets per free event, validates the same
registrant contact and optional group fields, limits an email to ten new
orders per trailing hour, and verifies Turnstile for new submissions. A
retry with the same details and attempt returns the already-issued tickets.
Closed registration, missing inventory and failed transactions cannot issue
tickets. Caps are per event, and a mixed order either issues every requested
ticket or issues none. The candidate does not email confirmations or write
registration records to the legacy sheet. Those are intentional differences.
The D1 order record is the source for new registrations. Never share its
internal signing material with registrants, staff exports, or reviewers.

## Verification and free limits

- Local Miniflare/workerd with D1 and a mocked Turnstile accepted **2,000 unique
  registrations in 20 waves of 100**. This is a workload check, not a hosted
  throughput figure.
- In a 120-request last-seat race, exactly five two-event orders fit. The
  other 115 were refused. A separate set of 25 concurrent retries returned
  one order and the same ticket numbers. A forced write failure rolled back
  both inventory changes and allowed a retry.
- A phone-width Chromium test exercised the new form and saved its two tickets
  into the existing My Tickets app. The separate offline app regression still
  runs. A physical device test is still open.
- Reference run used Node 24.22.3, Miniflare 4.20260730.0 and Playwright 1.62.1.
  The combined regression reported **129 passed, 0 failed, 9 existing CRM
  checks skipped**. No request went to the public registration endpoint.

Run with the listed test dependencies and a local Chromium installation:

```sh
CHROMIUM_PATH=/path/to/chromium NODE_PATH=/path/to/test/node_modules node --test registration-surge/surge.test.mjs tests/ticket-and-bus-pilot/*.test.js tests/ticket-and-bus-pilot/*.spec.js tests/v5-wired/*.test.js tests/registration-safeguards/*.test.js
```

The example uses Cloudflare's Free plan. Keep the account on Free. Published
quotas are **100,000 dynamic Worker requests per day**, **100,000 D1 rows
written per day**, and **5 million D1 rows read per day**. These are platform
quotas, with reads and writes for indexes and updates counted separately.
They are not order capacity and do not guarantee a rate. Static form assets
are served separately using the Worker asset route patterns. A quota error
can pause new registrations. The browser retains the current attempt so the
guest can retry after recovery.

- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [Static asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)

## Before opening registrations

1. Use a private HTTPS staging deployment on Free with a D1 staging binding,
   the migration in this directory, synthetic inventory, the private staging
   My Tickets URL, and a staging-domain Turnstile site key and secret. Keep
   the sample config closed. Put the secret in the platform secret store.
   Exercise real hosted traffic and collect latency, errors, quota usage and
   recorded orders against an agreed March burst target.
2. Run the same ticket-saving and offline-reopen sequence on a physical
   iPhone and Android. Verify QR read-back at the venue-side scan rehearsal
   and verify real bus-captain behavior through its staging endpoint.
3. Obtain independent Double No-Slop evidence and challenge review for the
   exact staged release. This producer report provides test evidence and
   makes no independent release certification.
4. Before any cutover, reconcile legacy ticket numbers and confirmed
   per-event issued quantities with approved event capacities. Preserve the
   legacy claim URL for existing tickets. Confirm that the reserved
   twelve-digit Worker ticket range cannot overlap the legacy numbers. Set up
   a restricted export from D1 for attendee operations and CRM. Include order
   ID, counts, names and contact only for authorized recipients, with no QR
   signing secrets. Verify how older and new tickets will be distinguished
   and checked at the gate, including duplicate scans and offline fallback.
5. Close legacy issuance before seeding production counters with the final
   reconciled issued quantities. Do not enable both issuers for the same
   inventory. If rolling back after any Worker issuance, close it first,
   reconcile the remaining event inventory, and keep issued claim URLs
   available. A disabled Worker only closes new orders and leaves claim
   lookup active. Do not switch the live Attend link until the rollout is
   approved and the phone, load and independent gates have passed.
