# V5 with registration safeguards (NON-PRODUCTION)

Branch: gkhn-registration-safeguards (draft PR 8). Not deployed. The live Apps Script
project "GKHN Website Forms" (Version 5, Nov 30, 2026, 5:40 PM) was not changed.

## Folders

- `apps-script/v5-source/`: the live Version 5 source, byte-identical copy of the eight
  editor files supplied by the owner (Code.gs, p2.gs ... p8.gs). Baseline only.
- `apps-script/v5-with-safeguards/`: the same eight files plus the guard.
  - Code.gs, p2.gs, p4.gs, p5.gs, p6.gs, p7.gs, p8.gs: byte-identical to V5.
  - p3.gs: V5 `doPost` renamed to `gkhnV5DoPost_(e, observe)`; three observation lines
    added (share the V5 submission ID; record the visitor confirmation send outcome).
    No other V5 line changed.
  - RegistrationSafeguards.gs: the guard module (ledger, delivery log, validation,
    integrity). New option `releaseAfterReserve`; optional external submission ID.
  - V5GuardWiring.gs: defines the public `doPost`, which runs the guard, calls
    `gkhnV5DoPost_`, then records the outcome.

## How the guard sits in front of V5

1. `doPost(e)` (V5GuardWiring.gs) calls `gkhnGuardEnter_(e)` for Attend posts that pass
   the V5 honeypot and contract checks and carry valid quantities and a usable email.
   Every other post goes straight to V5 unchanged.
2. Participation labels that contradict the per-event quantities are replaced with the
   labels implied by the quantities before V5 reads the fields. Blank labels are left
   as submitted.
3. The guard reserves the request in the "Idempotency Log" sheet (state IN_PROGRESS)
   under the script lock, then releases the lock. V5 takes the script lock itself in
   rateLimited, logSubmission, issueTickets and the Resends queue, and script locks are
   not re-entrant.
   - Completed earlier: answered with the V5 success page; V5 is not called, so no
     second Submissions row, ticket or email.
   - Still in progress, busy, key reused with different data: V5 error page; V5 not called.
4. `gkhnV5DoPost_(e, observe)` runs the unchanged V5 logic (record, issueTickets,
   notification, confirmation with ticket HTML, QR PNG and PDF).
5. `gkhnGuardExit_` reads V5's own records: Submissions status, Ticket List rows for the
   V5 submission ID, Resends and Errors. It sets the ledger to COMPLETED,
   ALLOCATION_MISMATCH or FAILED_BEFORE_ALLOCATION and writes email and PDF outcomes to
   the "Delivery Log" sheet.

## Recovery

- V5 issueMissingTickets, the Resends queue and resendTicket stay the recovery tools.
- `gkhnRetryFailedConfirmationEmails()` (editor only, never scheduled) resends through
  V5 resendTicket for FAILED email rows. V5 resendTicket sends one ticket, so the
  Delivery Log records RESENT_ONE_TICKET for the team to check.

## Deployment prerequisites (not done)

- Add a script property `GKHN_FINGERPRINT_KEY` (a random secret). Without it the guard
  steps aside and V5 runs unchanged.
- Two new sheets are created in the log book on first use: "Idempotency Log", "Delivery Log".
- The Attend page idempotency key script is on this branch only.

## Limits

- Derived key fallback (pages without `_idempotency_key`, that is the current live
  page): the same email with the same quantities is treated as a repeat for as long as
  the ledger row exists. A person who deliberately registers again with the same email
  and counts would be answered as a repeat.
- Client key (branch Attend page only): the key is kept in sessionStorage for the tab
  session. V5 answers with its own ticket page rather than redirecting to `?sent=1`, so
  the key is normally not renewed after a success. A deliberate second registration in
  the same tab would be answered as a repeat. Owner decision needed on whether to scope
  the key to one submission attempt.
- IN_PROGRESS rows left by a crash need a manual check; there is no automatic recovery.
- Tests use an in-memory Apps Script mock. They do not run inside Google Apps Script.
