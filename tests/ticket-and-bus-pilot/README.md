# March ticket and bus rehearsal

The ticket change is in the safeguarded Apps Script source. It uses the existing
Ticket List and claim QR codes. Set `GKHN_TICKET_DOWNLOAD_PILOT=true` only in an
isolated Apps Script copy with a separate test sheet, synthetic registrations and
a controlled mail sink. Use the standard safeguards configuration for that copy.
The live form endpoint and production deployment were not changed.

The success and ticket claim pages offer a downloadable HTML ticket with the
original QR and a Print / Save as PDF option. The HTML copy is self-contained
and leaves out external artwork. An email failure after ticket issuance still
shows the issued ticket, even if the notification to organizers also fails.
The registration form still collects an email. Existing email delivery and
recovery run as before.

The bus rehearsal uses the fixture in `bus-rehearsal.html`. Open the file locally
and enter `VIGIL-01`. Mark a subset of the five sample riders and record their
arrival. Mark a late arrival separately and print the roster. This is an offline,
single-tab rehearsal. The sample code only picks the fixture. It never grants
access to personal data or writes to the bus registry or Ticket List. Close or
reload the tab to reset.

The browser checks use synthetic data and mocked Apps Script services. They
cover forced email failure, downloading and opening the two tickets offline,
opening the claim page, a wrong bus code, partial boarding and a late arrival.
Run them with Playwright and Chromium installed.

```sh
node --test tests/ticket-and-bus-pilot/pilot.spec.js
```

Before public use, verify the download inside Google's deployed iframe on iOS
and Android, prove the ticket recipient can save it when mail fails, and confirm
the authorization, storage and reconciliation design for real bus manifests.
Registration without collecting email is outside this build. The app and shared bus workflow are described below.

## Website tickets and shared bus roster

The March website’s `my-tickets/` page displays the original ticket design with a browser-based offline cache. The Attend page and opt-in Apps Script confirmation link directly to it. The transfer
fragment carries the original QR bitmap, event and ticket number. It carries
no name or contact fields, and is cleared from the address before saving.
The offline shell is cached. The ticket itself lives in device storage and its
QR opens the existing live claim record when scanned with connectivity. Offline
phone display alone does not verify admission. The existing download and print
options remain available. Export and import let attendees transfer tickets between browsers or devices.

For a staging Apps Script copy, add the bus server and HTML file and set
`GKHN_BUS_CAPTAIN_ENABLED=true` plus a separate private random
`GKHN_BUS_CAPTAIN_KEY` of at least 32 characters. Use an isolated sheet and
synthetic names. An Apps Script editor provisions each bus with
`gkhnProvisionBus_(busId, capacity, passengerNames)` in an editor-only workflow
and gives the returned code privately to that captain. The sheet retains a
code hash and the roster. Captains open the staging Apps Script URL with
`?captain=1` and enter the code on the page. A saved boarding snapshot persists
across devices, stale saves require review, and revocation stops subsequent
access. The paper roster is the fallback when bus check-in loses connectivity.
Bus boarding does not alter the event Ticket List. Keep the sheet access scoped
to the authorized operations team. Define retention and printed roster handling
before using real names.

## Double No-Slop producer review

- **Technical evidence.** Run the existing registration suites and
  `phone-and-captain.spec.js`. The synthetic phone-width browser exercises
  all 12 tickets with mail disabled, an offline reopen through the service worker,
  export/import into separate storage, and isolated deletion. The original ticket
  number and credential were checked by decoding the QR rendered offline.
- **Bus evidence.** Synthetic end-to-end and server checks cover authorization
  and roster isolation, partial arrival, late arrival, correction, revocation,
  persistence across reload, retry and conflicting device writes.
- **Scope.** No vendor, per-ticket charge, or new paid service was introduced.
  Existing hosting and Apps Script capacity still apply. No production
  data or deployments were used for these tests.
- **Release verdict HOLD.** A deployed iPhone and Android browser and
  scan rehearsal, production-size capacity evidence, and the independent
  evidence and challenge receipts required by the internal pilot remain open.
  The producer's review is unsigned and supplies no release certification.

## Mobile browser rehearsal

Run the browser checks with Playwright, Chromium, WebKit, jsQR and pngjs
installed.

```sh
GKHN_PHONE_PROFILES=android,iphone GKHN_VERIFY_RENDERED_QR=true node --test tests/ticket-and-bus-pilot/phone-and-captain.spec.js
```

The December 8, 2026 run passed with Chromium 158 (Pixel 7 profile) and
WebKit 26.5 (iPhone 13 profile) on Linux. Each run issued 12 synthetic
tickets with email delivery forced to fail, saved them on the website,
made the origin unreachable and reopened the page in a new tab. The
tickets, event details, Phoenix Tree and printable layout were verified.
A QR decoded from the saved view matched the original issued claim URL
in both profiles. Import and export were also checked.

The test removes access to the local origin instead of relying on
Playwright's offline toggle. This verifies the website's offline cache
in both engines. It does not exercise the OS share sheet, phone camera,
or the device's real airplane-mode and browser-relaunch behavior. The
physical-phone and independent Double No-Slop release checks remain open.
