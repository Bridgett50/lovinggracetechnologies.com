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
An installable attendee app and registration without collecting email are
outside this rehearsal.
