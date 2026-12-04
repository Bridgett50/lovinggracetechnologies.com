# GKHN registration safeguards (proposed, non-production)

Branch `gkhn-registration-safeguards`. Nothing here is deployed. The live Apps Script web app (project "GKHN Website Forms", Version 5) and `main` are unchanged.

## What was recovered from Codex

| Item | Status | Where |
|---|---|---|
| Prepared 391-row import transaction | Recovered | March Drive, folder 00: "GKHN-TECH-004 Consolidated Import Transaction.json" (1iZxErkE6misQ_7mQZ_rVq11-ZfD_dq2u) |
| 74 recovered historical records | Recovered inside that transaction; all 74 matched to their source CRM Documents row | same file |
| 105 excluded records with reasons | Recovered inside that transaction | same file |
| Codex GKHN-TECH-001 to 009 reports | Recovered | March Drive, folder 18 |
| Proposed registration correction code | Not found in GitHub (all branches, PRs), the March Drive, or the box | likely only in Codex's private environment |
| Eleven isolated test results | Not found | likely only in Codex's private environment |
| Browser test evidence | Not found | likely only in Codex's private environment |
| Deployed Apps Script Version 5 source (8 files) | Not readable: the Drive connector cannot export Apps Script projects, no clasp or Apps Script API credential is set up, and no saved copy was found | Apps Script project 1zf4e0yGs9GGvUhnkPXhEyGXdnba3K238pS6N8olcquiFtsOiz59UsjMz |

## Design of the guard layer

`RegistrationSafeguards.gs` is a guard that runs before the existing ticket logic and records delivery state after it. It does not replace ticket allocation, HTML/PDF ticket generation, claim pages or recovery handling. Because the Version 5 source could not be read, the tests run it against `tests/registration-safeguards/simulated-ticket-system.js`, a stand-in that models only the behaviours documented in source CRM Documents rows 1157, 1159 and 1161. It is not a copy of the deployed code.

| Safeguard | How |
|---|---|
| Request-level duplicate protection | Client idempotency key (`_idempotency_key`, added to the Attend page on this branch), scoped to one registration attempt, plus a short-window (10 minute) content-fingerprint check for requests without a client key (no derived key, no indefinite suppression); durable "Idempotency Log" ledger; replay returns the first result |
| Concurrent registration safety | In front of V5 the guard releases the `LockService` script lock right after reserving, because V5 takes the script lock itself and script locks are not re-entrant; the durable IN_PROGRESS ledger row blocks a second copy of the same attempt; other requests that cannot get the lock get BUSY; a stale IN_PROGRESS row is resolved by the editor-run `gkhnReconcileStaleRequests` |
| Server-side ticket quantity validation | Only "0" to "6" per free event; 0/0 rejected; 7, negative, decimal, blank, omitted rejected; paid special events rejected on free registration |
| Participation-label reconciliation | Server recomputes labels from quantities and rejects mismatches, duplicates, unknown and paid labels |
| Allocation integrity | Issued tickets checked against per-event quantities, unique numbers, ticket number format and collisions with existing Ticket List numbers |
| Email and PDF failure recovery | "Delivery Log" per submission and channel (SENT, FAILED, UNKNOWN); retry only FAILED, capped at 5 attempts; UNKNOWN needs reconciliation; retries never issue tickets |
| Attendee data protection | Ledger and delivery log hold submission IDs and keyed fingerprints only; replay results drop email, name, phone and claim keys; formula-injection guard; claim page masking modelled |

## Integration (only after the Version 5 source is exported and reviewed, with owner approval)

1. Add `RegistrationSafeguards.gs` to the project as a new file.
2. Add two new sheets to the submissions workbook: "Idempotency Log" and "Delivery Log" (headers in `IDEMPOTENCY_HEADERS` and `DELIVERY_HEADERS`).
3. Set script property `GKHN_FINGERPRINT_KEY` to a random value (owner does this in the editor; never paste it in chat).
4. Call `beginRegistration` at the top of the existing `doPost` for `_form=attend`; call `completeRegistration` after the existing allocation and delivery.
5. Add a time-driven trigger for `retryFailedDeliveries`.

## Tests (synthetic data only)

- `tests/registration-safeguards/safeguards.test.js`: safeguards with mocked LockService, CacheService, PropertiesService, SpreadsheetApp sheets and MailApp.
- `tests/registration-safeguards/form-routing.test.js`: 20 form contracts against the site source.
- `tests/registration-safeguards/crm-sync.test.js`: final transaction checks; needs `GKHN_MIGRATION_DIR` pointing at the Drive migration files (not stored in this public repo).
- `tests/browser/frontend.spec.js`: Playwright on a local copy, Chromium, Firefox and WebKit, with axe-core. All Apps Script endpoint requests are intercepted locally.
