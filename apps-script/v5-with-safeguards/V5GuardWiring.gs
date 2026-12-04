/**
 * GKHN registration safeguards wired in front of the live Version 5 endpoint.
 * NON-PRODUCTION. Branch gkhn-registration-safeguards. Not deployed.
 *
 * Code.gs, p2.gs and p4.gs to p8.gs in this folder are byte-identical
 * copies of the live Version 5 source. p3.gs differs only as described
 * below. This file is new. The guard does not replace any V5 function:
 *
 * - In p3.gs of this folder, V5's `function doPost(e)` is renamed
 *   `function gkhnV5DoPost_(e, observe)`. Its body is unchanged apart from
 *   two observation lines around the visitor confirmation send. The public
 *   doPost entry point is defined in this file and calls gkhnV5DoPost_.
 * - The existing ticket logic (issueTickets, the allocator, issueMissingTickets,
 *   the Resends queue, buildTicketEmail) is called only by V5 itself.
 *
 * What the guard adds for the Attend form only:
 * 1. Request-level duplicate protection scoped to one registration attempt.
 *    With the client key `_idempotency_key` (added to the Attend page on this
 *    branch), a repeat of the same attempt is answered without calling V5, so
 *    no second Submissions row, ticket or email; a deliberate new registration
 *    carries a new key. Without a client key (R2.1), a short-window check on
 *    the normalized content fingerprint catches a repeat of the same content
 *    within 10 minutes; after that window the same content is a new
 *    registration. There is no email-derived key and no indefinite
 *    suppression. A repeat while the first attempt is still running, or while
 *    it is held as RECOVERY_PENDING, gets the recoverable error page and is
 *    not processed.
 * 2. Participation-label reconciliation: before V5 reads the fields, the
 *    `participation` values are replaced with the labels implied by the
 *    validated per-event quantities, so the stored record cannot carry
 *    labels that contradict the ticket counts.
 * 3. Allocation integrity: after V5 returns, the Ticket List rows carrying
 *    this submission ID are compared with the requested quantities.
 * 4. Delivery log: the confirmation email and PDF outcomes are recorded per
 *    submission ID by observing the sends V5 makes. V5's own Resends queue
 *    and issueMissingTickets remain the recovery tools for tickets. The
 *    editor-run gkhnRecoverFailedConfirmations() sends one complete
 *    confirmation with every ticket and the PDF; it never issues tickets.
 *
 * Locking: V5 takes the script lock itself (rateLimited, logSubmission,
 * issueTickets, Resends). Script locks are not re-entrant, so the guard
 * releases its lock as soon as the request is reserved.
 *
 * Fail-closed (R1): if the guard itself throws for a guarded Attend request,
 * the request is refused with the recoverable error page. V5 is not called,
 * nothing is recorded and no ticket is allocated. Other forms are unchanged.
 */

// R1: fail closed. Every Attend post that passes the V5 honeypot and contract
// checks is a guarded request. If the guard cannot run (exception, missing
// configuration), the request is answered with the recoverable V5 error page
// and V5 is not called, so nothing is recorded and no ticket is allocated.
function doPost(e) {
  var guarded = false;
  try { guarded = gkhnIsGuardedAttend_(e); } catch (ignore) { guarded = false; }
  var ctx = null;
  try {
    ctx = gkhnGuardEnter_(e);
  } catch (err) {
    try { logError("guard-enter", "safeguard failed: " + String(err) + (guarded ? "; Attend request refused (fail closed)" : ""), "attend", ""); } catch (ignore) {}
    if (guarded) return gkhnRecoverableErrorPage_();
    ctx = null;
  }
  if (ctx && ctx.stop) return ctx.page;
  if (guarded && !(ctx && ctx.guard)) {
    // Guarded Attend request that the guard did not reserve or refuse.
    try { logError("guard-enter", "guard did not reserve a guarded Attend request; refused (fail closed)", "attend", ""); } catch (ignore) {}
    return gkhnRecoverableErrorPage_();
  }

  var observe = ctx ? { mails: [] } : null;
  if (observe) {
    // R4: re-point the ledger row from its placeholder to the real V5
    // submission ID as soon as V5 creates it (before any sheet write).
    observe.onSubmissionId = function (sid) {
      if (sid && sid !== ctx.submissionId) {
        gkhnRepointLedger_(ctx.services, ctx.guard, sid);
        ctx.submissionId = sid;
        ctx.guard.submissionId = sid;
      }
    };
  }
  var out;
  try {
    out = gkhnV5DoPost_(e, observe);
  } catch (err) {
    if (ctx && ctx.guard) { try { gkhnGuardExit_(ctx, null, observe, true); } catch (ignore) {} }
    throw err;
  }
  if (ctx && ctx.guard) {
    try { gkhnGuardExit_(ctx, out, observe, false); } catch (err) {
      try { logError("guard-exit", "safeguard outcome not recorded; stale IN_PROGRESS reconciliation will check it: " + String(err), "attend", ctx.submissionId); } catch (ignore) {}
    }
  }
  return out;
}

function gkhnIsGuardedAttend_(e) {
  var p = (e && e.parameter) || {};
  if (p._form !== "attend" || p._honey) return false;
  var form = FORMS.attend;
  return !!form && p._token === FORM_TOKEN && p._next === form.next;
}

function gkhnRecoverableErrorPage_() {
  return resultPage(FORMS.attend ? FORMS.attend.next : FALLBACK_NEXT, "error");
}

/**
 * Deployment pre-check (editor only, read-only). Confirms the guard
 * configuration before any deployment. Reports presence only, never values.
 */
function gkhnCheckGuardConfiguration() {
  var props = PropertiesService.getScriptProperties();
  var report = {
    fingerprintKeySet: !!props.getProperty("GKHN_FINGERPRINT_KEY"),
    logBookSet: !!props.getProperty("LOG_SHEET_ID")
  };
  report.ready = report.fingerprintKeySet && report.logBookSet;
  return report;
}

// ------------------------------------------------------------------
// Observation of sends made by V5
// ------------------------------------------------------------------
// V5 p3 calls MailApp.sendEmail directly for the visitor confirmation.
// The renamed gkhnV5DoPost_ receives an optional observe object and
// records each MailApp.sendEmail outcome in it (see the one-line change
// in p3). V5's buildTicketEmail attaches the PDF; an observed visitor
// email with attachments means the PDF was generated and attached.

// ------------------------------------------------------------------
// Services adapter for the guard module
// ------------------------------------------------------------------
function gkhnGuardSheet_(name, headers) {
  var ss = logBook();
  var sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(headers);
  return sh;
}

function gkhnGuardServices_() {
  return {
    lock: {
      tryLock: function (ms) { try { LockService.getScriptLock().waitLock(ms); return true; } catch (err) { return false; } },
      releaseLock: function () { try { LockService.getScriptLock().releaseLock(); } catch (err) {} }
    },
    cache: CacheService.getScriptCache(),
    props: PropertiesService.getScriptProperties(),
    idemSheet: gkhnGuardSheet_("Idempotency Log", GkhnSafeguards.IDEMPOTENCY_HEADERS),
    deliverySheet: gkhnGuardSheet_("Delivery Log", GkhnSafeguards.DELIVERY_HEADERS),
    now: function () { return new Date(); },
    uuid: function () { return Utilities.getUuid(); }
  };
}

// ------------------------------------------------------------------
// Attend request reading (mirrors V5 p3 quantity rules)
// ------------------------------------------------------------------
function gkhnValues_(all, name) {
  var v = all ? all[name] : undefined;
  if (v === undefined || v === null) return null;
  return Object.prototype.toString.call(v) === "[object Array]" ? v.slice() : [v];
}

// Returns { valid, vigil, march, representation } using the same rules as
// V5 doPost: per-event fields each 0-6 and at least 1 total; a legacy
// "tickets" alone maps to the March and Rally (1-6); mixed is invalid.
function gkhnAttendQuantities_(all) {
  var v = gkhnValues_(all, "tickets_vigil");
  var m = gkhnValues_(all, "tickets_march");
  var l = gkhnValues_(all, "tickets");
  var rawV = v === null ? null : v.join(", ").trim();
  var rawM = m === null ? null : m.join(", ").trim();
  var rawL = l === null ? null : l.join(", ").trim();
  if ((rawV !== null || rawM !== null) && rawL !== null) return { valid: false, representation: "mixed" };
  if (rawV !== null || rawM !== null) {
    if (rawV === null || rawM === null || !/^[0-6]$/.test(rawV) || !/^[0-6]$/.test(rawM)) return { valid: false, representation: "per-event" };
    var qv = parseInt(rawV, 10), qm = parseInt(rawM, 10);
    if (qv + qm < 1) return { valid: false, representation: "per-event" };
    return { valid: true, vigil: qv, march: qm, representation: "per-event" };
  }
  if (rawL) {
    if (/^[1-6]$/.test(rawL)) return { valid: true, vigil: 0, march: parseInt(rawL, 10), representation: "legacy" };
    return { valid: false, representation: "legacy" };
  }
  return { valid: false, representation: "none" };
}

function gkhnCloneEvent_(e) {
  var all = {};
  var src = (e && e.parameters) || {};
  for (var k in src) {
    var v = src[k];
    all[k] = Object.prototype.toString.call(v) === "[object Array]" ? v.slice() : [v];
  }
  var p = {};
  var sp = (e && e.parameter) || {};
  for (var k2 in sp) p[k2] = sp[k2];
  return { parameter: p, parameters: all, postData: e && e.postData, queryString: e && e.queryString };
}

// ------------------------------------------------------------------
// Guard entry: runs before V5 doPost
// ------------------------------------------------------------------
function gkhnGuardEnter_(e) {
  if (!gkhnIsGuardedAttend_(e)) return null; // other forms, honeypot and contract failures: V5 unchanged
  var all = (e && e.parameters) || {};
  var form = FORMS.attend;

  // R1: required configuration is checked before anything is reserved.
  var services = gkhnGuardServices_();
  if (!services.props.getProperty("GKHN_FINGERPRINT_KEY")) {
    logError("guard-config", "GKHN_FINGERPRINT_KEY script property not set; Attend request refused (fail closed)", "attend", "");
    return { stop: true, page: gkhnRecoverableErrorPage_() };
  }

  // R5: mandatory validation, no fallthrough to V5 on validation failure.
  // Quantities use the V5 rules, including the legacy "tickets" field from a
  // stale page, which maps to the March and Rally. An invalid quantity is
  // refused here without a record, as in the proposed safeguard design.
  var q = gkhnAttendQuantities_(all);
  var errors = [];
  if (!q.valid) errors.push("QUANTITY_INVALID_" + q.representation.toUpperCase().replace("-", "_"));

  // Email and contact checks, the same required fields as the Attend form.
  var email = "";
  var emailVals = gkhnValues_(all, "email");
  if (emailVals) { var ev = emailVals.join(", ").trim(); if (EMAIL_RE.test(ev)) email = ev; }
  if (!email) errors.push("EMAIL_INVALID");
  ["name", "city", "state"].forEach(function (f) {
    var v = gkhnValues_(all, f);
    if (!v || !v.join(", ").trim()) errors.push("REQUIRED_" + f.toUpperCase());
  });
  if (gkhnValues_(all, "special_event_tickets")) errors.push("PAID_EVENT_ON_FREE_REGISTRATION");
  var keyVals = gkhnValues_(all, "_idempotency_key");
  var clientKey = keyVals ? keyVals.join("").trim() : "";
  if (clientKey && !/^[A-Za-z0-9_-]{16,80}$/.test(clientKey)) errors.push("IDEMPOTENCY_KEY_INVALID");
  if (errors.length) {
    logError("guard-validation", "Attend request refused before V5: " + errors.join(","), "attend", "");
    return { stop: true, page: gkhnRecoverableErrorPage_() };
  }

  var view = gkhnCloneEvent_(e);
  view.parameters.tickets_vigil = [String(q.vigil)];
  view.parameters.tickets_march = [String(q.march)];
  delete view.parameters.tickets; // legacy representation already mapped above

  // R7: stored participation labels always match the validated quantities,
  // blank labels included. The canonical labels are written into the request
  // that V5 stores.
  var submittedLabels = (gkhnValues_(all, "participation") || []).map(function (v) { return String(v).trim(); }).filter(function (v) { return v !== ""; });
  var rec = GkhnSafeguards.reconcileParticipation({ participation: submittedLabels }, { vigil: q.vigil, march: q.march });
  var canonical = rec.canonical.slice();
  view.parameters.participation = canonical.slice();
  if (!rec.ok) {
    e.parameters = e.parameters || {};
    e.parameters.participation = canonical.slice();
    if (e.parameter) e.parameter.participation = canonical.length ? canonical[0] : "";
    logError("guard-participation", "participation labels set to the validated quantities (submitted " +
      submittedLabels.length + ", canonical " + canonical.length + ")", "attend", "");
  }

  // Placeholder until V5 creates the real submission ID (shared through observe).
  var submissionId = "guard-pending-" + Utilities.getUuid();
  var guard = GkhnSafeguards.beginRegistration(view.parameters, services, { submissionId: submissionId, releaseAfterReserve: true });
  if (!guard.proceed) {
    var code = guard.response && guard.response.code;
    if (guard.duplicate) {
      return { stop: true, page: resultPage(form.next, "success") };
    }
    if (code === "VALIDATION_FAILED") {
      logError("guard-validation", "Attend request refused by guard validation before V5", "attend", "");
    }
    // IN_PROGRESS, RECOVERY_PENDING, BUSY, key reused, needs review, validation:
    // refused with the recoverable error page. V5 is not called.
    return { stop: true, page: gkhnRecoverableErrorPage_() };
  }
  return { guard: guard, services: services, submissionId: guard.submissionId, quantities: q, form: form, email: email };
}

// ------------------------------------------------------------------
// Guard exit: runs after V5 doPost returned (or threw)
// ------------------------------------------------------------------
function gkhnSheetRows_(name) {
  var ss = logBook();
  var sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 1) return [];
  return sh.getRange(1, 1, sh.getLastRow(), Math.max(sh.getLastColumn(), 1)).getValues();
}

function gkhnRepointLedger_(services, guard, submissionId) {
  var values = services.idemSheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === guard.context.key) { services.idemSheet.getRange(i + 1, 2).setValue(submissionId); return; }
  }
}

// R8: V5 administrative recovery records for a submission whose Submissions
// row could not be written: an Errors row "record-failed" or a Resends row with
// the reason "registration record write failed".
function gkhnHasAdminRecovery_(submissionId) {
  var errors = gkhnSheetRows_("Errors");
  if (errors.some(function (r) { return String(r[4] || "") === submissionId && String(r[1] || "") === "record-failed"; })) return true;
  var resends = gkhnSheetRows_("Resends");
  return resends.some(function (r) { return String(r[1] || "") === submissionId && /registration record write failed/.test(String(r[4] || "")); });
}

function gkhnSubmissionStatus_(submissionId) {
  var rows = gkhnSheetRows_("Submissions");
  if (!rows.length) return { found: false };
  var headers = rows[0].map(function (h) { return String(h || ""); });
  var idCol = headers.indexOf("Submission ID");
  var stCol = headers.indexOf("Status");
  if (idCol < 0) return { found: false };
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][idCol] || "") === submissionId) return { found: true, status: String(rows[i][stCol] || "") };
  }
  return { found: false };
}

function gkhnTicketsForSubmission_(submissionId) {
  var sh = ticketListSheet();
  var rows = readTicketListRows(sh);
  var out = [];
  var seen = {};
  var counts = {};
  rows.forEach(function (r) {
    var n = parseTicketNumber(r.number);
    if (n !== null) counts[r.number] = (counts[r.number] || 0) + 1;
    if (r.submissionId === String(submissionId)) { out.push({ number: r.number, event: r.event }); seen[r.number] = 1; }
  });
  return { mine: out, counts: counts };
}

function gkhnGuardExit_(ctx, out, observe, threw) {
  var services = ctx.services;
  var sid = (observe && observe.submissionId) || ctx.submissionId;
  if (sid !== ctx.submissionId) { gkhnRepointLedger_(services, ctx.guard, sid); ctx.guard.submissionId = sid; }
  var sub = gkhnSubmissionStatus_(sid);
  var recorded = sub.found && /^RECEIVED/.test(sub.status);
  var tickets = gkhnTicketsForSubmission_(sid);
  services.existingTicketNumbers = function () { return tickets.counts; };

  var obs = observe || { mails: [] };
  var email = "unknown";
  var pdf = "unknown";
  var visitorMails = obs.mails.filter(function (m) { return ctx.email && m.to.toLowerCase() === ctx.email.toLowerCase(); });
  if (visitorMails.length) {
    var okMail = visitorMails.filter(function (m) { return m.ok; });
    if (okMail.length) {
      email = "sent";
      pdf = okMail.some(function (m) { return m.attachments; }) ? "generated" : "failed";
    } else {
      // R3.2: V5's visitor confirmation threw. Classify with gkhnClassifySendError_.
      // A quota refusal known to have happened before the send stays FAILED.
      // Any other exception (including a timeout after the send call) is UNKNOWN
      // and is never auto-resent.
      var errText = "";
      visitorMails.forEach(function (m) { if (m.error) errText = String(m.error); });
      if (!errText) errText = gkhnConfirmationErrorText_(sid);
      if (gkhnClassifySendError_(errText) === "not_sent") { email = "failed"; pdf = "failed"; }
      else { email = "unknown"; pdf = "unknown"; }
    }
  } else {
    var classified = gkhnClassifyUnobservedSend_(sid);
    if (classified) { email = classified; pdf = classified; }
    else if (!recorded) { email = "not_applicable"; pdf = "not_applicable"; }
  }

  var outcome;
  if (!recorded) {
    // V5 did not record the registration (record write failed, rejected, or threw).
    // R8: if V5 left an administrative recovery record for this submission ID,
    // hold the attempt as RECOVERY_PENDING instead of allowing a retry.
    outcome = { allocated: false, recoveryPending: gkhnHasAdminRecovery_(sid) };
  } else {
    outcome = {
      allocated: true,
      tickets: tickets.mine,
      email: email === "not_applicable" ? "unknown" : email,
      pdf: pdf === "not_applicable" ? "unknown" : pdf,
      result: { tickets: tickets.mine.map(function (t) { return { number: t.number, event: t.event }; }) }
    };
  }
  if (threw && !recorded) {
    // R8.1: keep the recoveryPending flag found above. An exception from V5 must
    // not turn an attempt with an administrative recovery record into
    // FAILED_BEFORE_ALLOCATION, which would let a retry be processed again.
    outcome = { allocated: false, recoveryPending: !!(outcome && outcome.recoveryPending) };
  }
  var done = GkhnSafeguards.completeRegistration(ctx.guard, outcome, services);
  if (done.state === "ALLOCATION_MISMATCH") {
    logError("guard-allocation", "ticket count does not match requested quantities for this submission (vigil " +
      ctx.quantities.vigil + ", march " + ctx.quantities.march + "; issued " + tickets.mine.length + ")", "attend", sid);
  }
  return done;
}

var GKHN_RECOVERY_MAX_ATTEMPTS_ = 5;

// ---------------------------------------------------------------------------
// R3.1: atomic recovery claim.
// Delivery Log columns H and I hold the recovery owner and claim time:
//   H "Recovery owner"   I "Recovery claimed"
// A claim is taken under the script lock: the rows of one submission are read
// again inside the lock, checked, and set to RECOVERY_IN_PROGRESS with this
// run's owner and time. The lock is released before any PDF build or send. A
// second recovery run that overlaps sees RECOVERY_IN_PROGRESS and skips.
// A claim left behind by a stopped execution (older than 15 minutes) becomes
// UNKNOWN and needs admin resolution; it is never retried automatically.
// ---------------------------------------------------------------------------
var GKHN_RECOVERY_CLAIM_COLUMNS_ = ["Recovery owner", "Recovery claimed"];
var GKHN_RECOVERY_CLAIM_STALE_MINUTES_ = 15;

function gkhnEnsureClaimColumns_(sheet) {
  var width = sheet.getLastColumn();
  if (width < 9) {
    sheet.getRange(1, 8, 1, 2).setValues([GKHN_RECOVERY_CLAIM_COLUMNS_]);
  }
}

function gkhnDeliveryRowsFor_(sheet, sid) {
  gkhnEnsureClaimColumns_(sheet);
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0] || "") !== String(sid)) continue;
    out.push({ row: i + 1, channel: String(values[i][1] || ""), state: String(values[i][2] || ""),
      attempts: Number(values[i][3] || 0), owner: String(values[i][7] || ""), claimed: values[i][8] });
  }
  return out;
}

function gkhnClaimAgeMinutes_(claimed) {
  var t = (claimed instanceof Date) ? claimed.getTime() : new Date(claimed || 0).getTime();
  if (!t || isNaN(t)) return Infinity;
  return (new Date().getTime() - t) / 60000;
}

// purpose: "confirmation" (send the complete confirmation to the registrant) or
// "pdf_admin" (regenerate the PDF for the team).
// Returns { claimed: true, owner } or { claimed: false, reason }.
// Whole-log sweep at the start of a recovery run: stale claims become UNKNOWN
// (pdf_admin: FAILED, nothing was sent to anyone). Returns the number changed.
function gkhnSweepStaleClaims_(sheet) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return 0; }
  try {
    gkhnEnsureClaimColumns_(sheet);
    var values = sheet.getDataRange().getValues();
    var n = 0;
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][2] || "") !== "RECOVERY_IN_PROGRESS") continue;
      if (gkhnClaimAgeMinutes_(values[i][8]) < GKHN_RECOVERY_CLAIM_STALE_MINUTES_) continue;
      sheet.getRange(i + 1, 3).setValue(String(values[i][1] || "") === "pdf_admin" ? "FAILED" : "UNKNOWN");
      sheet.getRange(i + 1, 6).setValue("STALE_RECOVERY_CLAIM");
      sheet.getRange(i + 1, 8).setValue("");
      n++;
    }
    return n;
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function gkhnClaimRecovery_(sheet, sid, purpose) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return { claimed: false, reason: "BUSY" }; }
  try {
    var rows = gkhnDeliveryRowsFor_(sheet, sid);
    var owner = "recovery-" + Utilities.getUuid();
    var now = new Date();
      // Stale claims from a stopped execution: UNKNOWN, admin resolution.
    rows.forEach(function (r) {
      if (r.state === "RECOVERY_IN_PROGRESS" && gkhnClaimAgeMinutes_(r.claimed) >= GKHN_RECOVERY_CLAIM_STALE_MINUTES_) {
        var back = r.channel === "pdf_admin" ? "FAILED" : "UNKNOWN";
        sheet.getRange(r.row, 3).setValue(back);
        sheet.getRange(r.row, 6).setValue("STALE_RECOVERY_CLAIM");
        sheet.getRange(r.row, 8).setValue("");
        r.state = back;
      }
    });
    if (rows.some(function (r) { return r.state === "RECOVERY_IN_PROGRESS"; })) return { claimed: false, reason: "CLAIMED_BY_OTHER_RUN" };
    if (rows.some(function (r) { return r.state === "SENDING" || r.state === "UNKNOWN"; })) return { claimed: false, reason: "UNKNOWN_NEEDS_ADMIN" };

    var email = rows.filter(function (r) { return r.channel === "email"; })[0];
    var pdf = rows.filter(function (r) { return r.channel === "pdf"; })[0];
    var admin = rows.filter(function (r) { return r.channel === "pdf_admin"; })[0];
    var toClaim = [];
    if (purpose === "confirmation") {
      if (email && email.state === "SENT") return { claimed: false, reason: "ALREADY_SENT" };
      toClaim = rows.filter(function (r) { return (r.channel === "email" || r.channel === "pdf") && r.state === "FAILED"; });
      if (!toClaim.length) return { claimed: false, reason: "NOTHING_TO_RECOVER" };
      if (toClaim.some(function (r) { return r.attempts >= GKHN_RECOVERY_MAX_ATTEMPTS_; })) return { claimed: false, reason: "EXHAUSTED" };
    } else if (purpose === "pdf_admin") {
      if (!(email && email.state === "SENT" && pdf && pdf.state === "FAILED")) return { claimed: false, reason: "NOTHING_TO_RECOVER" };
      if (admin && admin.state === "PDF_REGENERATED_FOR_TEAM") return { claimed: false, reason: "ALREADY_REGENERATED" };
      if (admin) {
        toClaim = [admin];
      } else {
        sheet.appendRow([sid, "pdf_admin", "FAILED", 0, "", "", now, "", ""]);
        toClaim = gkhnDeliveryRowsFor_(sheet, sid).filter(function (r) { return r.channel === "pdf_admin"; });
      }
    } else if (purpose === "attendee_pdf") {
      // R6.1: deliver the PDF to the attendee. Only when the confirmation email
      // was delivered and the attendee has not received the PDF.
      if (!(email && email.state === "SENT" && pdf && pdf.state === "FAILED")) return { claimed: false, reason: "NOTHING_TO_DELIVER" };
      toClaim = [pdf];
    } else {
      return { claimed: false, reason: "UNKNOWN_PURPOSE" };
    }
    toClaim.forEach(function (r) {
      sheet.getRange(r.row, 3).setValue("RECOVERY_IN_PROGRESS");
      sheet.getRange(r.row, 8).setValue(owner);
      sheet.getRange(r.row, 9).setValue(now);
    });
    return { claimed: true, owner: owner, rows: toClaim.map(function (r) { return r.row; }) };
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

// Finish a claim: only rows still owned by this run are updated.
// newState: SENT, FAILED, UNKNOWN, PDF_REGENERATED_FOR_TEAM, PDF_PRIVACY_UNCONFIRMED.
function gkhnFinishClaim_(sheet, sid, owner, newState, errorClass) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return false; }
  try {
    var rows = gkhnDeliveryRowsFor_(sheet, sid);
    var t = new Date();
    var n = 0;
    rows.forEach(function (r) {
      if (r.owner !== owner || r.state !== "RECOVERY_IN_PROGRESS") return;
      sheet.getRange(r.row, 3).setValue(newState);
      sheet.getRange(r.row, 4).setValue(r.attempts + 1);
      sheet.getRange(r.row, 5).setValue(t);
      sheet.getRange(r.row, 6).setValue(errorClass || "");
      sheet.getRange(r.row, 7).setValue(t);
      sheet.getRange(r.row, 8).setValue("");
      n++;
    });
    return n > 0;
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

// R3.2: classify the outcome of a send call.
// - "sent": the call returned normally.
// - "not_sent": the service refused before sending (daily quota exhausted).
// - "unknown": anything else (exception, timeout, ambiguous). The message may
//   have been accepted, so it is never retried automatically.
// Error text from a V5 "confirmation-failed" Errors row for this submission.
function gkhnConfirmationErrorText_(sid) {
  var text = "";
  gkhnSheetRows_("Errors").forEach(function (r) {
    if (String(r[4] || "") === sid && String(r[1] || "") === "confirmation-failed") text = String(r[2] || "");
  });
  return text;
}

// Classify a send that V5 did not observe as a visitor mail. Returns
// "failed", "unknown", or "" if there is no send record to classify.
function gkhnClassifyUnobservedSend_(sid) {
  var errors = gkhnSheetRows_("Errors");
  var quota = errors.some(function (r) {
    return String(r[4] || "") === sid && String(r[1] || "") === "quota";
  });
  if (quota) return "failed";
  var confirmText = gkhnConfirmationErrorText_(sid);
  if (confirmText) return gkhnClassifySendError_(confirmText) === "not_sent" ? "failed" : "unknown";
  var reasons = gkhnSheetRows_("Resends").filter(function (r) { return String(r[1] || "") === sid; })
    .map(function (r) { return String(r[4] || ""); }).join(" ");
  if (!reasons) return "";
  return gkhnClassifySendError_(reasons) === "not_sent" ? "failed" : "unknown";
}

function gkhnClassifySendError_(err) {
  var m = String(err && err.message || err || "");
  // Apps Script quota message: "Service invoked too many times for one day: email".
  if (/quota|too many times/i.test(m) && !/timeout|timed out/i.test(m)) return "not_sent";
  return "unknown";
}

// R6.1: keep a Drive file private to its owner. Returns true only when the
// private setting was confirmed. No sharing link is created or returned.
// DriveApp.createFile is usually private already, but that is not treated as
// confirmation unless setSharing succeeds.
function gkhnKeepDriveFilePrivate_(file) {
  try {
    if (file && typeof file.setSharing === "function") {
      file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      return true;
    }
  } catch (err) {
    logError("guard-recovery-pdf-sharing", String(err), "attend", "");
  }
  return false;
}

// R6.1: remove a generated file whose private setting could not be confirmed,
// so no possibly-shared copy is left.
function gkhnTrashUnconfirmedDriveFile_(file, sid) {
  try {
    if (file && typeof file.setTrashed === "function") {
      file.setTrashed(true);
      return true;
    }
  } catch (err) {
    logError("guard-recovery-pdf-trash", String(err), "attend", sid || "");
  }
  return false;
}

/**
 * R3, R3.1, R3.2, R4.1, R6 and R6.1: recovery of failed confirmations and PDFs.
 * Editor only, never scheduled. Never issues tickets.
 *
 * For each submission with a FAILED email or PDF row in the Delivery Log:
 * - R3.1: the submission is claimed atomically (lock plus RECOVERY_IN_PROGRESS
 *   with owner and timestamp). A concurrent run skips a claimed submission.
 * - R4.1: the full allocation-integrity check must pass (per-event counts,
 *   unique ticket IDs, IDs linked to this submission, stored participation
 *   labels match the quantities). Otherwise the submission is held.
 * - Confirmation failed: one complete confirmation built with V5
 *   buildTicketEmail for all of the submission's tickets (HTML, inline QR
 *   images, one PDF with every ticket) is sent once to the registrant email
 *   only, as an attachment. R3.2: an exception from the send call is UNKNOWN,
 *   not retryable FAILED. If the PDF cannot be built, nothing is sent and the
 *   rows stay FAILED (retryable, the send was not attempted).
 * - R6.1: confirmation already delivered and only the PDF failed: the PDF is
 *   regenerated and saved as a private Drive file for the team (channel
 *   pdf_admin, PDF_REGENERATED_FOR_TEAM). Nothing is sent to the attendee.
 *   The attendee pdf row stays FAILED until gkhnDeliverPdfToAttendee sends the
 *   PDF as an attachment to the registrant (PDF_DELIVERED_TO_ATTENDEE).
 */
function gkhnRecoverFailedConfirmations() {
  var sheet = gkhnGuardSheet_("Delivery Log", GkhnSafeguards.DELIVERY_HEADERS);
  gkhnEnsureClaimColumns_(sheet);
  var values = sheet.getDataRange().getValues();
  var summary = { checked: 0, sent: 0, failed: 0, unknown: 0, heldPartial: 0, skippedUnknown: 0, skippedClaimed: 0, busy: 0, exhausted: 0, pdfRegenerated: 0 };
  summary.staleClaimsMarkedUnknown = gkhnSweepStaleClaims_(sheet);
  values = sheet.getDataRange().getValues();
  var sids = [];
  for (var i = 1; i < values.length; i++) {
    var sid = String(values[i][0] || "");
    if (sid && sids.indexOf(sid) < 0) sids.push(sid);
  }
  sids.forEach(function (sid) {
    var rows = gkhnDeliveryRowsFor_(sheet, sid);
    var email = rows.filter(function (r) { return r.channel === "email"; })[0];
    var pdf = rows.filter(function (r) { return r.channel === "pdf"; })[0];
    var admin = rows.filter(function (r) { return r.channel === "pdf_admin"; })[0];
    var pdfOnly = !!(email && email.state === "SENT" && pdf && pdf.state === "FAILED");
    var confirmationFailed = rows.some(function (r) { return (r.channel === "email" || r.channel === "pdf") && r.state === "FAILED"; }) && !(email && email.state === "SENT");
    if (pdfOnly && admin && admin.state === "PDF_REGENERATED_FOR_TEAM") return;
    if (!pdfOnly && !confirmationFailed) {
      if (rows.some(function (r) { return r.state === "RECOVERY_IN_PROGRESS"; })) summary.skippedClaimed++;
      else if (rows.some(function (r) { return r.state === "SENDING" || r.state === "UNKNOWN"; })) summary.skippedUnknown++;
      return;
    }
    var purpose = pdfOnly ? "pdf_admin" : "confirmation";
    var claim = gkhnClaimRecovery_(sheet, sid, purpose);
    if (!claim.claimed) {
      if (claim.reason === "CLAIMED_BY_OTHER_RUN") summary.skippedClaimed++;
      else if (claim.reason === "BUSY") summary.busy++;
      else if (claim.reason === "UNKNOWN_NEEDS_ADMIN") summary.skippedUnknown++;
      else if (claim.reason === "EXHAUSTED") summary.exhausted++;
      return;
    }
    summary.checked++;

    // R4.1: full allocation-integrity check before anything is built or sent.
    var integrity = gkhnAllocationIntegrityForSubmission_(sid);
    if (!integrity.ok) {
      gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "ALLOCATION_INTEGRITY");
      summary.heldPartial++;
      logError("guard-recovery", "confirmation recovery held: allocation integrity failed (" + integrity.problems.join(",") + "); review, V5 issueMissingTickets handles a shortfall", "attend", sid);
      return;
    }
    var tickets = gkhnFullTicketsForSubmission_(sid);
    var to = String(tickets[0].email || "");
    if (!to || !EMAIL_RE.test(to)) {
      gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "REGISTRANT_EMAIL_INVALID");
      summary.failed++;
      return;
    }

    if (purpose === "pdf_admin") {
      // Never emails the attendee. The PDF is saved for the team only when
      // privacy is confirmed. Otherwise the row is not marked
      // PDF_REGENERATED_FOR_TEAM. The trash helper's return value decides
      // whether the log says the file was trashed or that it may remain.
      var pdfOnlyBuild = buildTicketEmail(tickets);
      var saved = null;
      var privateOk = false;
      var trashed = false;
      if (pdfOnlyBuild.attachments && pdfOnlyBuild.attachments.length) {
        try {
          saved = DriveApp.createFile(pdfOnlyBuild.attachments[0]);
          saved.setName("GKHN-recovered-tickets-" + sid + ".pdf");
          privateOk = gkhnKeepDriveFilePrivate_(saved);
        } catch (err) {
          logError("guard-recovery-pdf-save", String(err), "attend", sid);
        }
      }
      if (saved && !privateOk) trashed = gkhnTrashUnconfirmedDriveFile_(saved, sid);
      var adminState, errClass, note;
      if (privateOk) {
        adminState = "PDF_REGENERATED_FOR_TEAM";
        errClass = "";
        note = "PDF regenerated and saved privately for the team; attendee PDF delivery is separate (gkhnDeliverPdfToAttendee)";
        summary.pdfRegenerated++;
      } else if (saved) {
        adminState = "PDF_PRIVACY_UNCONFIRMED";
        errClass = trashed ? "PDF_PRIVACY_UNCONFIRMED" : "PDF_TRASH_FAILED";
        note = trashed
          ? "PDF privacy could not be confirmed; the generated file was trashed; nothing was sent to the attendee"
          : "PDF privacy could not be confirmed; the generated file could not be trashed and may remain; nothing was sent to the attendee";
        summary.pdfPrivacyUnconfirmed = (summary.pdfPrivacyUnconfirmed || 0) + 1;
        summary.failed++;
      } else {
        adminState = "FAILED";
        errClass = "PDF_NOT_BUILT";
        note = "PDF could not be regenerated";
        summary.failed++;
      }
      gkhnFinishClaim_(sheet, sid, claim.owner, adminState, errClass);
      logError("guard-recovery-pdf", note, "attend", sid);
      return;
    }

    var enrich = buildTicketEmail(tickets);
    var pdfOk = !!(enrich.attachments && enrich.attachments.length);
    if (!pdfOk) {
      // The send was not attempted, so a later run may retry.
      gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "PDF_NOT_BUILT");
      summary.failed++;
      logError("guard-recovery-pdf", "PDF could not be generated; complete confirmation not sent", "attend", sid);
      return;
    }
    var result;
    try {
      var body = ATTEND_CONFIRMATION + "\n\nTicket numbers:\n" +
        tickets.map(function (t) { return t.number + " - " + (t.event || "March and Rally"); }).join("\n");
      var mailOptions = { name: SENDER_NAME };
      if (enrich.htmlBody) mailOptions.htmlBody = enrich.htmlBody;
      if (enrich.inlineImages) mailOptions.inlineImages = enrich.inlineImages;
      mailOptions.attachments = enrich.attachments;
      MailApp.sendEmail(to, ATTEND_CONFIRMATION.split("\n")[0].trim(), body, mailOptions);
      result = "sent";
    } catch (err) {
      result = gkhnClassifySendError_(err);
      logError("guard-recovery-email", "send outcome " + result + ": " + String(err), "attend", sid);
    }
    if (result === "sent") { gkhnFinishClaim_(sheet, sid, claim.owner, "SENT", ""); summary.sent++; }
    else if (result === "not_sent") { gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "QUOTA"); summary.failed++; }
    else { gkhnFinishClaim_(sheet, sid, claim.owner, "UNKNOWN", "SEND_OUTCOME_UNKNOWN"); summary.unknown++; }
  });
  return summary;
}

/**
 * R6.1: attendee PDF delivery. Editor only, run by the team on purpose for one
 * submission. Sends the ticket PDF as an attachment only to the registrant
 * email on the Ticket List. No link is created. Uses the same atomic claim.
 * Status on channel "pdf": PDF_DELIVERED_TO_ATTENDEE, FAILED (not sent,
 * retryable) or UNKNOWN (admin resolution). Admin regeneration (pdf_admin) is
 * not changed.
 */
function gkhnDeliverPdfToAttendee(submissionId) {
  var sid = String(submissionId || "");
  if (!sid) return { delivered: false, reason: "NO_SUBMISSION_ID" };
  var sheet = gkhnGuardSheet_("Delivery Log", GkhnSafeguards.DELIVERY_HEADERS);
  var claim = gkhnClaimRecovery_(sheet, sid, "attendee_pdf");
  if (!claim.claimed) return { delivered: false, reason: claim.reason };
  var integrity = gkhnAllocationIntegrityForSubmission_(sid);
  if (!integrity.ok) {
    gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "ALLOCATION_INTEGRITY");
    return { delivered: false, reason: "ALLOCATION_INTEGRITY", problems: integrity.problems };
  }
  var tickets = gkhnFullTicketsForSubmission_(sid);
  var to = tickets.length ? String(tickets[0].email || "") : "";
  if (!to || !EMAIL_RE.test(to)) {
    gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "REGISTRANT_EMAIL_INVALID");
    return { delivered: false, reason: "REGISTRANT_EMAIL_INVALID" };
  }
  var built = buildTicketEmail(tickets);
  if (!(built.attachments && built.attachments.length)) {
    gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "PDF_NOT_BUILT");
    return { delivered: false, reason: "PDF_NOT_BUILT" };
  }
  var result;
  try {
    var body = "Your ticket PDF for the God Knew Her Name March on Washington is attached.\n\nTicket numbers:\n" +
      tickets.map(function (t) { return t.number + " - " + (t.event || "March and Rally"); }).join("\n");
    MailApp.sendEmail(to, "Your ticket PDF: God Knew Her Name March on Washington", body,
      { name: SENDER_NAME, attachments: built.attachments });
    result = "sent";
  } catch (err) {
    result = gkhnClassifySendError_(err);
    logError("guard-attendee-pdf", "send outcome " + result + ": " + String(err), "attend", sid);
  }
  if (result === "sent") { gkhnFinishClaim_(sheet, sid, claim.owner, "PDF_DELIVERED_TO_ATTENDEE", ""); return { delivered: true }; }
  if (result === "not_sent") { gkhnFinishClaim_(sheet, sid, claim.owner, "FAILED", "QUOTA"); return { delivered: false, reason: "QUOTA" }; }
  gkhnFinishClaim_(sheet, sid, claim.owner, "UNKNOWN", "SEND_OUTCOME_UNKNOWN");
  return { delivered: false, reason: "UNKNOWN_NEEDS_ADMIN" };
}

// Compatibility name from the earlier draft; same behaviour.
function gkhnRetryFailedConfirmationEmails() { return gkhnRecoverFailedConfirmations(); }

// Full ticket objects (with claim key, name, place and email) for one submission.
function gkhnFullTicketsForSubmission_(submissionId) {
  var rows = readTicketListRows(ticketListSheet());
  var out = [];
  rows.forEach(function (r) {
    if (r.submissionId !== String(submissionId)) return;
    var city = String(r.city || ""), state = String(r.state || "");
    out.push({ number: r.number, name: String(r.name || ""), city: city, state: state,
      place: city ? (state ? city + ", " + state : city) : state,
      key: r.key, event: r.event, email: String(r.email || "") });
  });
  return out;
}

// Requested per-event quantities from the Submissions record (V5 v3.9 rules).
function gkhnRequestedQuantities_(submissionId) {
  var rows = gkhnSheetRows_("Submissions");
  if (!rows.length) return { ok: false };
  var h = rows[0].map(function (x) { return String(x || ""); });
  var idc = h.indexOf("Submission ID");
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][idc] || "") !== String(submissionId)) continue;
    var get = function (name) { var c = h.indexOf(name); return c < 0 ? null : String(rows[i][c] === undefined || rows[i][c] === null ? "" : rows[i][c]).trim(); };
    var v = get("tickets_vigil"), m = get("tickets_march"), l = get("tickets");
    if ((v !== null && v !== "") || (m !== null && m !== "")) {
      if (!/^[0-6]$/.test(v || "") || !/^[0-6]$/.test(m || "")) return { ok: false };
      return { ok: true, vigil: parseInt(v, 10), march: parseInt(m, 10) };
    }
    if (l && /^[1-6]$/.test(l)) return { ok: true, vigil: 0, march: parseInt(l, 10) };
    return { ok: false };
  }
  return { ok: false };
}

function gkhnCountsMatch_(tickets, requested) {
  var vigil = tickets.filter(function (t) { return t.event === EVENT_VIGIL; }).length;
  var march = tickets.length - vigil;
  return vigil === requested.vigil && march === requested.march;
}

// Stored participation labels for a submission (Submissions column
// "participation"; V5 joins multiple values with ", ").
function gkhnStoredParticipation_(submissionId) {
  var rows = gkhnSheetRows_("Submissions");
  if (!rows.length) return null;
  var h = rows[0].map(function (x) { return String(x || ""); });
  var idc = h.indexOf("Submission ID"), pc = h.indexOf("participation");
  if (idc < 0 || pc < 0) return null;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][idc] || "") === String(submissionId)) return String(rows[i][pc] || "");
  }
  return null;
}

/**
 * R4.1: full allocation-integrity validation, shared by stale-request
 * reconciliation and by confirmation and PDF recovery.
 * - Requested per-event quantities can be read from Submissions.
 * - Per-event ticket counts match the requested quantities.
 * - Ticket numbers have the V5 format and are unique in this submission and in
 *   the whole Ticket List (GkhnSafeguards.checkAllocationIntegrity).
 * - Every counted ticket is linked to this submission ID, and no ticket row of
 *   this submission has a blank ticket number.
 * - The stored participation labels equal the labels implied by the requested
 *   quantities (blank labels do not match).
 */
function gkhnAllocationIntegrityForSubmission_(submissionId) {
  var sid = String(submissionId || "");
  var problems = [];
  var req = gkhnRequestedQuantities_(sid);
  if (!sid || !req.ok) return { ok: false, problems: ["REQUESTED_QUANTITIES_UNREADABLE"] };
  var all = readTicketListRows(ticketListSheet());
  var counts = {};
  var mine = [];
  all.forEach(function (r) {
    if (r.number) counts[r.number] = (counts[r.number] || 0) + 1;
    if (r.submissionId === sid) mine.push(r);
  });
  mine.forEach(function (r) {
    if (!r.number) problems.push("TICKET_ROW_WITHOUT_NUMBER");
  });
  var base = GkhnSafeguards.checkAllocationIntegrity({ vigil: req.vigil, march: req.march },
    mine.map(function (r) { return { number: r.number, event: r.event }; }),
    { existingTicketNumbers: function () { return counts; } });
  base.problems.forEach(function (p) { problems.push(p.code); });

  var stored = gkhnStoredParticipation_(sid);
  var canonical = [];
  GkhnSafeguards.FREE_EVENTS.forEach(function (ev) { if (req[ev.key] > 0) canonical.push(ev.label); });
  var storedText = stored === null ? "" : String(stored);
  var found = canonical.filter(function (label) { return storedText.indexOf(label) >= 0; });
  var remainder = storedText;
  found.forEach(function (label) { remainder = remainder.split(label).join(""); });
  remainder = remainder.replace(/[\s,]/g, "");
  if (found.length !== canonical.length || remainder !== "") problems.push("PARTICIPATION_LABELS_MISMATCH");
  return { ok: problems.length === 0, problems: problems };
}

/**
 * R4: bounded reconciliation of stale IN_PROGRESS ledger rows (editor only).
 * A row is stale when it has been IN_PROGRESS for at least 15 minutes (longer
 * than the Apps Script execution limit). For each stale row, at most 50 per run:
 * - Submissions RECEIVED and full allocation integrity passes (R4.1): COMPLETED.
 *   COMPLETED means allocation complete only.
 * - Submissions RECEIVED and allocation integrity fails: ALLOCATION_MISMATCH
 *   (review; V5 issueMissingTickets handles a shortfall).
 * - R4.2: delivery is reconciled separately from allocation, from the Delivery
 *   Log, Resends and Errors, and written to the ledger summary as
 *   delivery.status: DELIVERED, DELIVERY_FAILED, DELIVERY_UNKNOWN or
 *   NO_DELIVERY_RECORD. Allocation complete does not mean delivery complete.
 * - No Submissions row, V5 administrative recovery record exists: RECOVERY_PENDING.
 * - No Submissions row and no recovery record: FAILED_BEFORE_ALLOCATION.
 * - Ledger still holds its "guard-pending-" placeholder: RECOVERY_PENDING. V5
 *   now shares its real submission ID at the start of the request, so this only
 *   happens if that early update failed or for rows from an earlier build.
 * Never issues or sends anything.
 */
var GKHN_STALE_MINUTES_ = 15;
var GKHN_RECONCILE_BATCH_ = 50;

function gkhnReconcileStaleRequests() {
  var services = gkhnGuardServices_();
  var sheet = services.idemSheet;
  var values = sheet.getDataRange().getValues();
  var now = services.now().getTime();
  var summary = { checked: 0, completed: 0, mismatch: 0, recoveryPending: 0, failedBeforeAllocation: 0 };
  for (var i = 1; i < values.length && summary.checked < GKHN_RECONCILE_BATCH_; i++) {
    if (String(values[i][2] || "") !== "IN_PROGRESS") continue;
    var updated = new Date(values[i][5] || values[i][4] || 0).getTime();
    if (!(now - updated >= GKHN_STALE_MINUTES_ * 60000)) continue;
    summary.checked++;
    var sid = String(values[i][1] || "");
    var sub = gkhnSubmissionStatus_(sid);
    var recorded = sub.found && /^RECEIVED/.test(sub.status);
    var state;
    var integrity = null;
    if (recorded) {
      integrity = gkhnAllocationIntegrityForSubmission_(sid);
      state = integrity.ok ? "COMPLETED" : "ALLOCATION_MISMATCH";
    } else if (gkhnHasAdminRecovery_(sid)) {
      state = "RECOVERY_PENDING";
    } else if (sid.indexOf("guard-pending-") === 0) {
      // R4: placeholder never re-pointed. V5 may have died after writing the
      // Submissions row under its own ID, which cannot be matched here without
      // a time or key link. Hold for a person instead of allowing a retry.
      state = "RECOVERY_PENDING";
    } else {
      state = "FAILED_BEFORE_ALLOCATION";
    }
    sheet.getRange(i + 1, 3).setValue(state);
    sheet.getRange(i + 1, 6).setValue(services.now().toISOString());
    var delivery = gkhnDeliveryReconciliation_(sid);
    sheet.getRange(i + 1, 7).setValue(JSON.stringify({ reconciled: true, allocation: state,
      allocationProblems: integrity ? integrity.problems : [], delivery: delivery }));
    if (delivery.status === "DELIVERED") summary.deliveryDelivered = (summary.deliveryDelivered || 0) + 1;
    else summary.deliveryNotComplete = (summary.deliveryNotComplete || 0) + 1;
    if (state === "COMPLETED") summary.completed++;
    else if (state === "ALLOCATION_MISMATCH") summary.mismatch++;
    else if (state === "RECOVERY_PENDING") summary.recoveryPending++;
    else summary.failedBeforeAllocation++;
  }
  return summary;
}

function gkhnDeliveryStateFor_(sid) {
  var out = {};
  gkhnSheetRows_("Delivery Log").slice(1).forEach(function (r) {
    if (String(r[0] || "") === sid) out[String(r[1] || "")] = String(r[2] || "");
  });
  return out;
}

/**
 * R4.2: delivery reconciliation, separate from ticket allocation. Reads the
 * Delivery Log (email, pdf, pdf_admin), the V5 Resends queue and the Errors
 * sheet for one submission. Never sends anything.
 * status:
 * - DELIVERY_UNKNOWN: any UNKNOWN, SENDING or RECOVERY_IN_PROGRESS row. Needs
 *   admin resolution.
 * - DELIVERED: confirmation email SENT, and the attendee has the PDF (pdf SENT
 *   or PDF_DELIVERED_TO_ATTENDEE).
 * - DELIVERY_FAILED: email or attendee PDF FAILED, or an open Resends row.
 * - NO_DELIVERY_RECORD: none of the three sources has a row.
 */
function gkhnDeliveryReconciliation_(sid) {
  sid = String(sid || "");
  var log = gkhnDeliveryStateFor_(sid);
  var resends = gkhnSheetRows_("Resends").slice(1).filter(function (r) { return String(r[1] || "") === sid; })
    .map(function (r) { return { reason: String(r[4] || ""), status: String(r[6] || "") }; });
  var errors = gkhnSheetRows_("Errors").slice(1).filter(function (r) { return String(r[4] || "") === sid; })
    .map(function (r) { return String(r[1] || ""); });
  var openResends = resends.filter(function (r) { return !/^DONE$/i.test(r.status); });
  var states = [log.email, log.pdf].filter(function (x) { return x !== undefined; });
  var status;
  if (states.some(function (x) { return x === "UNKNOWN" || x === "SENDING" || x === "RECOVERY_IN_PROGRESS"; })) status = "DELIVERY_UNKNOWN";
  else if (log.email === "SENT" && (log.pdf === "SENT" || log.pdf === "PDF_DELIVERED_TO_ATTENDEE")) status = "DELIVERED";
  else if (states.some(function (x) { return x === "FAILED"; }) || openResends.length) status = "DELIVERY_FAILED";
  else if (!states.length && !resends.length && !errors.length) status = "NO_DELIVERY_RECORD";
  else status = "DELIVERY_UNKNOWN";
  return { status: status, deliveryLog: log, openResends: openResends.length, resends: resends.length, errorStages: errors };
}

/**
 * R8: the team marks an administrative recovery record as reconciled after it
 * has either entered the registration by hand or decided to discard it.
 * decision: "entered" (registration now in Submissions) or "discarded".
 * Only RECOVERY_PENDING rows can be released. "discarded" allows one new
 * attempt with the same request key; "entered" treats the key as completed.
 */
/**
 * R3.2: admin resolution of UNKNOWN delivery rows (editor only). The admin has
 * checked the registrant mailbox or the mail logs.
 * decision: "delivered" (the message arrived: SENT, or PDF_DELIVERED_TO_ATTENDEE
 * for the pdf channel) or "not_delivered" (FAILED, so recovery may try again).
 * Only UNKNOWN, SENDING and RECOVERY_IN_PROGRESS rows of the submission change.
 */
function gkhnResolveUnknownDelivery(submissionId, decision) {
  var sid = String(submissionId || "");
  var sheet = gkhnGuardSheet_("Delivery Log", GkhnSafeguards.DELIVERY_HEADERS);
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (err) { return "BUSY"; }
  try {
    var rows = gkhnDeliveryRowsFor_(sheet, sid);
    var n = 0;
    var t = new Date();
    rows.forEach(function (r) {
      if (r.channel === "pdf_admin") return;
      if (["UNKNOWN", "SENDING", "RECOVERY_IN_PROGRESS"].indexOf(r.state) < 0) return;
      var next;
      if (decision === "delivered") next = r.channel === "pdf" ? "PDF_DELIVERED_TO_ATTENDEE" : "SENT";
      else if (decision === "not_delivered") next = "FAILED";
      else return;
      sheet.getRange(r.row, 3).setValue(next);
      sheet.getRange(r.row, 6).setValue("ADMIN_RESOLVED_" + decision.toUpperCase());
      sheet.getRange(r.row, 7).setValue(t);
      sheet.getRange(r.row, 8).setValue("");
      n++;
    });
    if (decision !== "delivered" && decision !== "not_delivered") return "UNKNOWN DECISION";
    return n ? "RESOLVED " + n : "NOT FOUND";
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function gkhnResolveRecoveryPending(submissionId, decision) {
  var sheet = gkhnGuardSheet_("Idempotency Log", GkhnSafeguards.IDEMPOTENCY_HEADERS);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][1] || "") !== String(submissionId) || String(values[i][2] || "") !== "RECOVERY_PENDING") continue;
    var state = decision === "entered" ? "COMPLETED" : (decision === "discarded" ? "FAILED_BEFORE_ALLOCATION" : null);
    if (!state) return "UNKNOWN DECISION";
    sheet.getRange(i + 1, 3).setValue(state);
    return state;
  }
  return "NOT FOUND";
}
