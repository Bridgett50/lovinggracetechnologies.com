# March ticket release check

**Verdict HOLD.** The public site and registration endpoint were not changed.
The application code evaluated here is draft PR 15 commit
`7410cddcb2c8296fb36a52406a5494938b5f0ffc`. This evidence update adds a
synthetic regression test and this record. It does not alter application code.

## Completed in the local rehearsal

- A phone-width Chromium run saved 12 issued tickets with confirmation email
  unavailable and reopened those tickets after disconnecting the browser.
  An offline QR matched the corresponding synthetic claim credential. Export
  and import moved tickets between isolated browser storage contexts.
- A captain reopened a saved roster, counted a partial bus arrival, added a
  late rider, and received a version conflict for an outdated save. A
  deliberately held shared lock refused registration and boarding updates.
  Both operations succeeded when the lock cleared.
- Of 120 distinct valid submissions processed in one modeled burst, the first
  60 received tickets and the next 60 did not. There were 60 unique tickets,
  60 saved registrations, and zero messages sent. This used serial calls and
  the configured throttle. It did not model network saturation or measure
  Google Apps Script throughput.
- With 1,000, 10,000 and 50,000 synthetic ticket rows, one new registration read
  2,001, 20,001 and 100,001 Ticket List rows respectively. One valid ticket
  claim read 1,001, 10,001 and 50,001 rows respectively. These counts track
  Ticket List reads only and exclude other sheet traffic. The allocator reads
  the list while holding the script lock.

Repeat locally with Chromium and Playwright installed:

```sh
CHROMIUM_PATH=/path/to/chromium node --test tests/ticket-and-bus-pilot/*.test.js tests/ticket-and-bus-pilot/*.spec.js tests/v5-wired/*.test.js tests/registration-safeguards/*.test.js
```

Result on December 8, 2026 was 124 passed, nine pre-existing CRM checks
skipped, zero failed. No network traffic was directed at the public
registration endpoint. Apps Script services were mocked. No paid tools,
actual passenger data, or live credentials were used.

## Open release checks

| Check | Evidence required |
|---|---|
| Real iPhone and Android | Use an isolated HTTPS deployment with synthetic tickets. In Safari on iPhone and Chrome on Android, install to the home screen, keep the email inbox closed, save a ticket, turn on airplane mode, force-close and reopen the home-screen app, and show the QR. Decode the QR and confirm it belongs to the original test ticket. Repeat with a restored connection for captain check-in. Record device, OS, browser, revision and outcome. |
| March surge | The current shared limit is 60 submissions with the shared timed counter active. Full Ticket List reads grow as registrations accumulate. Agree on a burst target and test the exact isolated release under concurrent traffic with existing attendees represented by synthetic data. Record accepted and refused counts, duplicate allocations, recovery behavior, and capacity headroom. A file or device rehearsal alone does not close this check. |
| Independent Double No-Slop | The producer is excluded from both reviews. Send exact release bytes, original test inputs and raw results through the approved private channel. The separate challenger must work from original evidence and freeze initial findings before seeing the evidence reviewer’s findings. Retain scoped signed receipts with the registrar. No independent receipt or operational approval was verified for this candidate. |

App Script limits documented by [Google](https://developers.google.com/apps-script/guides/services/quotas)
are separate from the March code's own throttle. Do not treat vendor limits
or mock runtime durations as a measured registration rate. Keeping the rollout
free does not require exposing the public site to a capacity test.
