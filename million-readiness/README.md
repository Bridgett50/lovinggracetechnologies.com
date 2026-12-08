# Million-person campaign rehearsal

**Release HOLD.** No services were provisioned or published in this pass.
This folder is excluded from the public Pages build. Use separate staging
origins and service bindings for the Scroll, free registration, and paid
special events. Shared Cloudflare account quotas still apply to Workers
on the same account.

| Journey | State in this candidate |
|---|---|
| Add Your Name | Saves a private display name with a random, retry-safe attempt ID. No email, ticket, or place on-site is issued. Sixteen D1 bindings partition the write path. Names are never returned by the public endpoint. |
| Free March and Prayer Vigil | Use the separately tested `registration-surge/` service. It issues only against per-event inventory, preserves same-attempt retries, and delivers the tickets on-screen for My Tickets. |
| Fireside Chat, The Ball, Prayer Brunch | Three fixed-price, capped Stripe test Payment Links and an event-specific confirmation. One ticket per checkout. No live credentials or checkout links are accepted by this build. |

## Volume and free-plan boundary

The local rehearsal seeded one million synthetic rows across sixteen SQLite
databases and then exercised a 1,600-entry burst. This establishes the storage
layout and correctness with a million existing rows, rather than hosted burst
capacity. No real names were used. There is no claim that a million people can
attend in person, or that a million Scroll entries are a million distinct
confirmed people. Retries are deduplicated per attempt.

### Free-first profile

Start with up to eight physical Scroll databases and one separate free-ticket
database. Eight Scroll databases preserve all sixteen logical partitions by
pairing partitions on each database. A smaller setup can use one, two, or four
Scroll databases if the account already uses some of its ten database slots.
Verify the actual account's remaining slots before creating resources. Missing
bindings keep the Scroll closed. The example config is closed by default.

Generate the closed config with real database IDs from the assigned Free
account, and apply the migration to each database. No IDs are included here.

```sh
cd million-readiness/scroll
node generate-free-config.mjs <database-id-0> <database-id-1> > wrangler.toml
```

Even with one new row per successful entry, one million submissions require at
least one million database writes. One million people completing the current
entry form imply about two million dynamic requests before retries and other
traffic. The Free plan's 100,000 daily writes and 100,000 daily dynamic requests
are shared with the account's other activity. They do not support a same-day
million-entry launch. Open in measured waves, track actual Worker requests and
D1 usage during the hosted rehearsal, and budget for online QR lookups as well
as registration. A successful local load check does not establish an operating
ceiling for the hosted system.

If measurements justify an upgrade, the first option is more quota on the same
eight databases. Changing the plan does not require changing shard routing.
Do not change the database count with active writes or without migrating and
reconciling existing entries. For a later move from eight to sixteen, freeze
writes, move each record to its original logical partition, verify counts and
duplicate retries, then reopen. Any paid plan change still requires approval.

- [Worker limits](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [D1 database limits](https://developers.cloudflare.com/d1/platform/limits/)

## Special-event staging

Confirm each venue, usable seat count, ticket price, and refund terms. Complete
any venue or permit approval needed for sales. Use the March organizer's own
Stripe test account. Supply three separate one-time USD test Price IDs in a
private working copy of `paid/catalog.example.json`. The setup validates all
three prices and reconciles existing campaign links before creating missing
ones. It refuses changed or inactive existing links instead of silently
creating a second inventory pool.

Run the setup with `STRIPE_TEST_SECRET` supplied from approved secret custody
and `PAID_STAGING_ORIGIN` set to the exact test worker origin:

```sh
node million-readiness/paid/setup-test-links.mjs /private/staging-catalog.json
```

Store its configuration privately as `PAID_TEST_CATALOG` in staging and enable
`PAID_TEST_OPEN` only there. The separate test checkout shows a ticket after
server-side confirmation of the event, test mode, completed payment, expected
amount, quantity, and refund status. The checkout return page is a test
confirmation, not a real paid admission record. No card data enters this app.
Live payment activation, webhook-backed fulfillment and confirmation recovery,
and duplicate-safe venue redemption remain release work. Test last-seat
contention with real concurrent Stripe test sessions before relying on the
provider's completed-session limit. Keep Stripe receipts and refunds scoped to
the paid event. They never decide free March or Vigil entry.

- [Stripe Payment Link purchase limits](https://docs.stripe.com/payment-links/customize#limit-the-number-of-times-a-payment-link-can-be-paid)
- [Stripe fulfillment](https://docs.stripe.com/checkout/fulfillment)

## Tests and release gates

```sh
node --test million-readiness/readiness.test.mjs
```

Tests cover one million seeded entries, the 1,600-entry burst, 25 equivalent
retries, incorrect origins and challenge failures, and independence from the
free-ticket route. Mock Stripe tests cover separate capped links, safe repeat
setup, invalid or refunded payments, and no paid checkout by default.

Before any public link changes, exercise hosted staging under the agreed
traffic model and capture errors, throughput and quota usage. Run the exact
release on physical iPhone and Android devices. Save and reopen the free ticket
without internet or email, exercise captain arrival check-in, and complete a
test checkout for each special event. Retain independent Double No-Slop evidence
and challenge receipts on the exact release. Producer test results do not satisfy those gates.
