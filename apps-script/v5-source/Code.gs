// God Knew Her Name March on Washington — website form endpoint, v3.9
// (v3.8.1, Nov 30, 2026 — the three corrections from the v3.8 code
// check: print output is isolated to the ticket blocks on both
// pages; doGet treats the presence of a claim parameter, even an
// empty one, as a claim attempt that must fail generically; and
// the emailed QR image is generated locally as a PNG, so the
// claim key never goes to a third-party QR service.)
// (v3.9, Nov 30, 2026 — per-event tickets, owner ruling of Nov 30,
// 2026: "Only 2 tickets if they are separate events like the
// vigil"; "if they want 2 tickets we need for them to be able to
// reserve more tickets"; confirmed with the cap decision "Keep 6
// per event, extras under my name." Design v3.9.1 checked READY
// TO BUILD after two ChatGPT rounds (eight corrections resolved).
// In v3.9:
// - The Attend form sends tickets_vigil and tickets_march (0-6
//   each, at least 1 total). A stale page's legacy "tickets" maps
//   to the March and Rally before required-field validation;
//   both representations in one post are rejected as ambiguous.
// - Each Ticket List row is stamped with its event in the new
//   column J ("Event"), guarded before first write; a blank
//   Event on a historical row reads as March and Rally.
// - The ticket panel is per event: PRAYER VIGIL (Friday, October
//   22, 2027, 5:00 PM - 9:00 PM ET) or MARCH AND RALLY (Saturday,
//   October 23, 2027, 10:00 AM - 3:00 PM ET), identical on the
//   ticket page, claim page, email and PDF for that ticket.
// - Recovery counts and issues per event under the same single
//   lock; malformed stored quantities fail closed.)
// (v3.8, Nov 30, 2026 — built to the design ChatGPT approved READY
// after five checks (packets v2 + v3 + amendment v3.1; records
// chatgpt-form-v38-design-check*.md). Owner directives from
// scanning the v3.7 ticket on her phone: the QR must open the
// ticket's registration record; print/save from the ticket screen;
// location and time on the tickets; separate tickets per person;
// masked links, no long addresses on any ticket. In v3.8:
// - Ticket numbers come from an independent allocator in Script
//   Properties, never from Submissions rows; historical numbers
//   (GKHN-000010, GKHN-000011) are unchanged.
// - Each ticket's QR encodes its claim link (web app URL + ticket
//   number + a two-UUID claim key, a bearer credential). Scanning
//   opens the Registration record page: registered name, masked
//   email (owner decision), city/state, registered timestamp in
//   Central Time, live check-in status. A scan never checks in.
// - The Attend form takes a ticket quantity (1-6); each ticket is
//   issued separately with its own number, key and QR. Partial
//   and zero issuance follow the approved recovery design
//   (issueMissingTickets, ISSUANCE_RECOVERY alerts, fail-closed
//   over-count protection).
// - One lock acquisition per ticket operation; Ticket List writes
//   go through a lock-free internal helper.
// - Tickets carry the rally time and "Proposed location: The
//   National Mall, Washington, DC." with the approvals sentence;
//   a Print / Save as PDF button prints the ticket blocks only;
//   links are masked words on every ticket version and the PDF
//   carries the site name only.
// - The Ticket List gains Submission ID (H) and Claim key (I)
//   columns, outside the printed check-in area; a guarded
//   backfill gives the historical tickets their keys.)
// (v3.7, Nov 30, 2026 — owner direction: fix the ticket for people
// with long names, "we dont need the stub", the team must be able
// to print a spreadsheet of the tickets and scan the tickets, and
// the confirmation email must carry the designed ticket itself,
// not only a block of words:
// - The ticket page loses the perforated stub and the decorative
//   barcode strip. The artwork panel shows Toni's full artwork
//   unaltered (object-fit: contain). The registrant name is sized
//   by length (name-lg / name-md / name-sm) so long names fit.
// - The ticket carries a real QR code encoding the ticket number,
//   rendered as inline SVG by the qrcode-generator library
//   (Kazuhiko Arase, MIT) inlined at the end of this file.
// - The Attend confirmation email is the designed ticket: an HTML
//   ticket body (QR as an inline image) plus a printable PDF
//   attachment. The approved plain-text body is unchanged
//   byte-for-byte; every enrichment degrades gracefully, so the
//   email always sends and each failure is logged.
// - A "Ticket List" sheet in the log book carries one row per
//   issued ticket (number, name, city, state, email, registered
//   time, checked-in box): the printable spreadsheet for door
//   check-in. Tickets issued before v3.7 are backfilled once
//   from the Submissions sheet; runTicketListBackfill() runs
//   that backfill by hand from the editor.)
// (v3.6.1, Nov 30, 2026 — the three corrections from the v3.6 check
// (READY WITH REVISIONS), each verified against the code first:
// the team-notification result is tracked, so a form with no
// visitor confirmation never shows the success page when its only
// email failed (new recorded-not-notified page); the zero-quota
// and combined branches check the resend-row write before claiming
// a note was left, and the combined email becomes the resend
// record itself when its queue write fails.)
// (v3.6.2, Nov 30, 2026 — one wording correction from the v3.6.1
// check: confirmation forms whose resend row could not be written
// get their own page (recorded-confirmation-pending) instead of
// the recorded-not-notified page, whose "no confirmation email is
// sent for this form" line is true only for confirmation:null
// forms and stays exclusive to them.)
// (v3.6, Nov 30, 2026 — the correction round after the v3.5 check
// (verdict NOT READY, findings 1-12; Muse verified each finding
// against the code before adopting it):
// - Zero-quota outcome corrected: a recorded registration is never
//   shown the generic error page. The resend ROW is written without
//   an alert email (no quota needed), and the visitor gets the
//   recorded/ticket page with honest not-sent-yet wording.
// - The one-recipient case is designed, not stumbled into: with one
//   recipient left and a confirmation owed, ONE combined email to
//   the march inbox carries both the notification and the resend
//   alert, and the Resends row records it.
// - A failed team notification after a successful recording no
//   longer fails the visitor: the failure is logged to the Errors
//   sheet (the team's recovery record) and the visitor's own
//   confirmation still goes out.
// - Oversize outcomes follow what actually happened (notified /
//   recorded-only / neither) with a page for each.
// - The ticket page's email-pending wording no longer promises a
//   send: it says the email has not been sent yet and a note has
//   been left for the team.
// - Ticket numbers are never truncated (six digits minimum, longer
//   when the row number needs it). The Submissions sheet's rows are
//   the ticket record: never sort, delete, or restructure rows.
// - The ticket page is restyled after the Toni Green Diamond
//   Jubilee ticket the owner supplied (platinum and silver frame,
//   burgundy ribbon, framed details panel, perforated stub with the
//   ticket number and a barcode strip) — the owner's chosen design.
// Finding 1 (ticket persistence/retrieval) is answered by design:
// the ticket page is the immediate ticket and the emailed ticket
// (registry confirmation + ticket number) is the persistent copy;
// a look-up page is a later addition, not a launch blocker.)
// (v3.5, Nov 30, 2026: the two One Human Family forms join the registry
// (20 forms total); visitor confirmation emails no longer append the
// submission table — the table goes only to the organizing team, the
// visitor receives the clean confirmation; the Attend form issues a
// real ticket: the submissions-sheet row number becomes the ticket
// number (GKHN-000002 format), printed in the confirmation email and
// on a dedicated ticket result page styled as a ticket — cream card,
// double gold frame, event name, registrant name and city/state,
// dates, ticket number — shown only when the registration was
// recorded and the confirmation sent; when the confirmation is queued
// for resend, the ticket page carries a line saying the email will
// follow.)
// (v3.4, same day: the RECORDING FAILED recovery email now instructs
// the team explicitly — enter the registration manually, then send
// the form's registered confirmation to the visitor, keyed by the
// submission ID — so the promise on the record-failed page holds even
// when the separate resend alert cannot be delivered; oversize
// submissions get their own visitor page explaining the size limit
// and asking for a shortened resubmission.)
// (v3.3, same day: the RECEIVED path checks the sheet-write result —
// a failed write goes to a recovery path (team emailed the full
// submission as the recovery record, confirmation queued for resend,
// truthful "record-failed" page, never an ordinary success); field
// sizes are measured on the ORIGINAL values before any truncation —
// oversize fields/submissions are marked INCOMPLETE, never silently
// cut; resend-queue failures are logged and the alert email declares
// itself the fallback resend record when the queue row cannot be
// written.)
// (v3.2, same day: per-form field allowlists with required fields and
// size caps — unregistered fields are dropped, never stored; reserved
// spreadsheet headers guarded; the resend queue records the alert's
// actual outcome and writes under the script lock; rejection logging
// counter locked; every rejection and honeypot hit carries the
// submission ID.)
// (v3.1, same day: submission IDs; a real resend queue with an alert
// email to the march inbox, and visitor wording that says "alerted"
// only when the alert went out; mandatory sheet lock with the write
// result returned to the caller; field names sanitized as well as
// values; rate-limit counters updated under the script lock.)
// Replaces FormSubmit (whose confirmation emails Gmail filters to Spam).
// Deployed as a web app under the march's own Google account
// (godknewhernamemarch@gmail.com, created by Bridgett Nov 29, 2026), so
// every email is sent from the march's own Gmail. Deployment settings:
// execute as the march account; access "Anyone".
//
// v3 architecture (after two ChatGPT check rounds, Nov 29, 2026):
// - NATIVE form POST. The endpoint returns a result page rendered from
//   the actual outcome: success only when every required send really
//   succeeded; a plain error page otherwise. No fetch, no opaque
//   response, no success state the server did not earn.
// - SERVER-SIDE FORM REGISTRY. Each form's approved subject, approved
//   confirmation text, email requirement and return destination live
//   here, keyed by the _form field. Client-supplied _subject and
//   _autoresponse fields are ignored entirely, so the endpoint cannot
//   be turned into a relay for arbitrary mail.
// - Every submission is written to the log sheet BEFORE any email is
//   attempted, one column per field, values sanitized against formula
//   injection, writes wrapped in a script lock.
// - Email failures are written to an Errors sheet (the team's recovery
//   queue) and change what the visitor is told. A failed confirmation
//   on a confirmation form produces its own page: the registration is
//   recorded, the team has been alerted, the confirmation will be
//   resent. It never produces the success page.
// - Quota is checked before sending (MailApp.getRemainingDailyQuota).
//   The march account is a consumer Gmail account with a ceiling of
//   100 recipients per day, and notifications, confirmations, resend
//   alerts and any other account mail all draw on it — so 50
//   confirmation-carrying submissions a day is an upper bound,
//   not a capacity guarantee.
// - Rate limits (CacheService): at most 10 submissions per visitor
//   email address per hour and 60 submissions per hour overall.
//   Rejection logging is capped so the error log cannot be flooded.
// - The _token field is a speed bump only: it stops posts that never
//   loaded a form. It is not authentication and is not described as
//   such. The honeypot remains. Server-verified CAPTCHA is the known
//   phase-2 step if abuse appears; it needs a reCAPTCHA secret key
//   created in the march account.
// - The log spreadsheet is created in the march account's Drive and is
//   shared with no one; only the account holder can open it.
//
// The registry's confirmation texts are copied byte-for-byte from the
// approved constants in the site generator (generate.py). Do not edit
// them here without editing them there under the same approval.

var NOTIFY_TO = "godknewhernamemarch@gmail.com";
var SENDER_NAME = "God Knew Her Name March on Washington";
var SITE_BASE = "https://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/";
var FALLBACK_NEXT = SITE_BASE;
var FORM_TOKEN = "gkhn-site-form-v1";
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var RATE_PER_EMAIL_PER_HOUR = 10;
var RATE_TOTAL_PER_HOUR = 60;
var REJECTION_LOG_PER_HOUR = 30;

var ATTEND_CONFIRMATION = "Your Free Ticket\nYour registration for the God Knew Her Name March on Washington has been received.\nGod Knew Her Name March on Washington takes its name from 'God Knew Her Name,' the song by Toni Green. It is a testimony for people who prayed, served, and carried pain quietly and were still seen by God. This gathering carries that testimony to Washington.\nOctober 21–24, 2027\nWashington, DC\nMarch and Rally: Saturday, October 23, 2027\nKeep this confirmation as your free ticket.\nEvent locations, access arrangements and programming remain subject to applicable approvals and coordination.\nFor schedule information and updates, visit:\nGod Knew Her Name March on Washington\nhttps://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/\nFor Special Events information, visit the Special Events page.\nhttps://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/special-events/";

var SPECIAL_EVENTS_CONFIRMATION = "Your Special Event Ticket Requests\nYour special event ticket requests for the God Knew Her Name March on Washington have been received.\nThese selections record your interest and do not guarantee admission or complete a purchase.\nThe special events are paid, ticketed events, and their tickets will be sold separately from your free march registration.\nPrices and purchase details will be announced on the Updates page.\nThis confirmation is not a ticket.";

var TONI_HELP_CONFIRMATION = "Song Download Help\nYour message about your song download has been received for review.\nGod Knew Her Name March on Washington\nhttps://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/toni-green/";

var OHF_HOST_CONFIRMATION = "Thank you for stepping forward to host a One Human Family gathering.\n\nWe have received your host application.\n\nWhat happens next\n\nA member of the organizing team will review your information and contact you to confirm your identity, gathering location, local arrangements, date and time.\n\nSubmitting this application does not automatically confirm your gathering or place it on the public Find a Gathering page. Each gathering must be confirmed by a coordinator before it is listed.\n\nOnce your gathering is confirmed, we will send you the free One Human Family Host Kit and day guide by email when those materials are ready.\n\nThere is no fee to host a One Human Family gathering.\n\nThe testimony we carry\n\nGod Knew Her Name March on Washington takes its name from 'God Knew Her Name,' the song by Toni Green. It is a testimony for people who prayed, served, and carried pain quietly and were still seen by God. This gathering carries that testimony to Washington.\n\nThank you for helping bring that testimony into your community.\n\nGod Knew Her Name March on Washington\nOctober 21\u201324, 2027\nAnchor March: Saturday, October 23, 2027\n\nhttps://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/";

var FIND_GATHERING_CONFIRMATION = "Thank you for your interest in joining a One Human Family gathering.\n\nWe have received your information and the city and state where you are looking to gather.\n\nOne Human Family gatherings are being organized and confirmed across the country. As gatherings are confirmed, their public listings will appear on the Find a Gathering page.\n\nWhen a confirmed gathering is available near you, we will write to you using the email address you provided.\n\nSubmitting this interest form does not register you for a specific gathering. There is no fee to join a One Human Family gathering.\n\nThe testimony we carry\n\nGod Knew Her Name March on Washington takes its name from 'God Knew Her Name,' the song by Toni Green. It is a testimony for people who prayed, served, and carried pain quietly and were still seen by God. This gathering carries that testimony to Washington.\n\nThank you for wanting to be part of this day.\n\nGod Knew Her Name March on Washington\nOctober 21\u201324, 2027\nAnchor March: Saturday, October 23, 2027\n\nhttps://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/";

var GUIDE_CONFIRMATION = "Thank you for signing up.\nGod Knew Her Name March on Washington takes its name from 'God Knew Her Name,' the song by Toni Green. It is a testimony for people who prayed, served, and carried pain quietly and were still seen by God. This gathering carries that testimony to Washington.\nYour one-page guide, What to Know and How to Prepare, is here: https://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/guide/\nYou will receive march updates by email as details are confirmed.\nWhen you are ready, your march ticket is free. Register on the Attend page to receive your confirmation, which serves as your free ticket: https://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/attend/\nGod Knew Her Name March on Washington · October 21–24, 2027 · Washington, DC";

// key: { subject, confirmation (null = none), requireEmail, next }
var FORMS = {
  attend:             { subject: "God Knew Her Name March on Washington — Individual registration", confirmation: ATTEND_CONFIRMATION, requireEmail: true, next: SITE_BASE + "attend/?sent=1" },
  special_events:     { subject: "Special Event Ticket Requests: God Knew Her Name March", confirmation: SPECIAL_EVENTS_CONFIRMATION, requireEmail: true, next: SITE_BASE + "special-events/?sent=1" },
  for_artists:        { subject: "Invited Guests Inquiry: God Knew Her Name March on Washington", confirmation: null, requireEmail: false, next: SITE_BASE + "for-artists/?sent=1" },
  churches:           { subject: "God Knew Her Name March on Washington — Church registration", confirmation: null, requireEmail: false, next: SITE_BASE + "churches/?sent=1" },
  organizations:      { subject: "God Knew Her Name March on Washington — Organization registration", confirmation: null, requireEmail: false, next: SITE_BASE + "organizations/?sent=1" },
  states:             { subject: "God Knew Her Name March on Washington — Regional coordination application", confirmation: null, requireEmail: false, next: SITE_BASE + "states/?sent=1" },
  transportation:     { subject: "God Knew Her Name March on Washington — Transportation registration", confirmation: null, requireEmail: false, next: SITE_BASE + "transportation/?sent=1" },
  volunteer:          { subject: "God Knew Her Name March on Washington — Volunteer application", confirmation: null, requireEmail: false, next: SITE_BASE + "volunteer/?sent=1" },
  marshals:           { subject: "God Knew Her Name March on Washington — Marshal application", confirmation: null, requireEmail: false, next: SITE_BASE + "marshals/?sent=1" },
  sponsors:           { subject: "God Knew Her Name March on Washington — Sponsorship application", confirmation: null, requireEmail: false, next: SITE_BASE + "sponsors/?sent=1" },
  accessibility:      { subject: "God Knew Her Name March on Washington — Accessibility request", confirmation: null, requireEmail: false, next: SITE_BASE + "accessibility/?sent=1" },
  contact:            { subject: "God Knew Her Name March on Washington — Contact form", confirmation: null, requireEmail: false, next: SITE_BASE + "contact/?sent=1" },
  stories:            { subject: "Story Submission: God Knew Her Name March on Washington", confirmation: "Your story has been received for review.", requireEmail: true, next: SITE_BASE + "stories/?sent=1" },
  watch:              { subject: "Local Gathering Registration: God Knew Her Name March on Washington", confirmation: "Your local gathering registration has been received.", requireEmail: true, next: SITE_BASE + "watch/?sent=1" },
  guide:              { subject: "God Knew Her Name March on Washington — Guide and updates signup", confirmation: GUIDE_CONFIRMATION, requireEmail: true, next: SITE_BASE + "guide/" },
  toni_help:          { subject: "Toni Green Song Download Help: God Knew Her Name", confirmation: TONI_HELP_CONFIRMATION, requireEmail: true, next: SITE_BASE + "toni-green/?sent=1" },
  press_inquiry:      { subject: "Press Inquiry: God Knew Her Name March on Washington", confirmation: "Your press inquiry has been received for review.", requireEmail: true, next: SITE_BASE + "media/?sent=1" },
  media_accreditation:{ subject: "God Knew Her Name March on Washington — Media accreditation request", confirmation: null, requireEmail: false, next: SITE_BASE + "media/?sent=1" },
  one_human_family:   { subject: "One Human Family Host Application: God Knew Her Name March", confirmation: OHF_HOST_CONFIRMATION, requireEmail: true, next: SITE_BASE + "host-a-gathering/?sent=1" },
  find_gathering:     { subject: "One Human Family Gathering Interest: God Knew Her Name March", confirmation: FIND_GATHERING_CONFIRMATION, requireEmail: true, next: SITE_BASE + "find-a-gathering/?sent=1" }
};

// Per-form field allowlists, extracted from the actual built pages
// (every form's visible fields and the fields its HTML marks
// required). Only these fields are accepted; anything else submitted
// is dropped, counted, and never stored or mailed. Values are capped
// per field and per submission.
var MAX_VALUES_PER_FIELD = 20;