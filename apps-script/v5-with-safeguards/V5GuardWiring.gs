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
 * 1. Request-level duplicate protection: client key `_idempotency_key`
 *    (added to the Attend page on this branch) or a derived key. A repeat of
 *    a completed request is answered without calling V5, so no second
 *    Submissions row, ticket or email. A repeat while the first attempt is
 *    still running gets the plain V5 error page and is not processed.
 * 2. Participation-label reconciliation: before V5 reads the fields, the
 *    `participation` values are replaced with the labels implied by the
 *    validated per-event quantities, so the stored record cannot carry
 *    labels that contradict the ticket counts.
 * 3. Allocation integrity: after V5 returns, the Ticket List rows carrying
 *    this submission ID are compared with the requested quantities.
 * 4. Delivery log: the confirmation email and PDF outcomes are recorded per
 *    submission ID by observing the sends V5 makes. V5's own Resends queue
 *    and issueMissingTickets remain the recovery tools; a manual
 *    gkhnRetryFailedConfirmationEmails() reuses V5 resendTicket.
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
    email = okMail.length ? "sent" : "failed";
    pdf = okMail.some(function (m) { return m.attachments; }) ? "generated" : "failed";
  } else {
    // No visitor email observed. If V5 queued a resend or logged a quota or
    // confirmation failure for this submission, the email was not sent.
    var resends = gkhnSheetRows_("Resends");
    var queued = resends.some(function (r) { return String(r[1] || "") === sid; });
    var errors = gkhnSheetRows_("Errors");
    var failed = errors.some(function (r) {
      return String(r[4] || "") === sid && /^(confirmation-failed|quota)$/.test(String(r[1] || ""));
    });
    if (queued || failed) { email = "failed"; pdf = "failed"; }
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
  if (threw && !recorded) outcome = { allocated: false };
  var done = GkhnSafeguards.completeRegistration(ctx.guard, outcome, services);
  if (done.state === "ALLOCATION_MISMATCH") {
    logError("guard-allocation", "ticket count does not match requested quantities for this submission (vigil " +
      ctx.quantities.vigil + ", march " + ctx.quantities.march + "; issued " + tickets.mine.length + ")", "attend", sid);
  }
  return done;
}

/**
 * R3 and R6: recovery of failed confirmations and PDFs. Editor only, never
 * scheduled. Never issues tickets.
 *
 * For each submission with a FAILED email or PDF row in the Delivery Log:
 * - Every issued ticket of the submission is loaded from the Ticket List.
 * - If the issued tickets do not match the requested per-event quantities
 *   (partial issuance), nothing is sent: V5 issueMissingTickets is the recovery
 *   for missing tickets, and it emails the newly issued tickets itself.
 * - The complete confirmation is built with V5 buildTicketEmail for all of the
 *   submission's tickets (HTML, inline QR images, one PDF with every ticket)
 *   and sent once to the Ticket List email. The same email carries the PDF, so
 *   a failed PDF is recovered together with, or instead of, nothing else.
 * - Duplicate delivery: a row is marked SENDING before the send. A row left in
 *   SENDING (execution stopped during the send) or UNKNOWN is never retried
 *   automatically. SENT rows are skipped. At most 5 attempts per row.
 */
var GKHN_RECOVERY_MAX_ATTEMPTS_ = 5;

function gkhnRecoverFailedConfirmations() {
  var sheet = gkhnGuardSheet_("Delivery Log", GkhnSafeguards.DELIVERY_HEADERS);
  var values = sheet.getDataRange().getValues();
  var summary = { checked: 0, sent: 0, failed: 0, heldPartial: 0, skippedUnknown: 0, exhausted: 0 };
  var bySubmission = {};
  for (var i = 1; i < values.length; i++) {
    var sid = String(values[i][0] || "");
    if (!sid) continue;
    if (!bySubmission[sid]) bySubmission[sid] = [];
    bySubmission[sid].push({ row: i + 1, channel: String(values[i][1] || ""), state: String(values[i][2] || ""), attempts: Number(values[i][3] || 0) });
  }
  Object.keys(bySubmission).forEach(function (sid) {
    var rows = bySubmission[sid];
    var failedRows = rows.filter(function (r) { return r.state === "FAILED"; });
    if (rows.some(function (r) { return r.state === "SENDING" || r.state === "UNKNOWN"; })) {
      if (failedRows.length) summary.skippedUnknown++;
      return;
    }
    if (!failedRows.length) return;
    summary.checked++;
    if (failedRows.some(function (r) { return r.attempts >= GKHN_RECOVERY_MAX_ATTEMPTS_; })) { summary.exhausted++; return; }

    var tickets = gkhnFullTicketsForSubmission_(sid);
    var requested = gkhnRequestedQuantities_(sid);
    if (!tickets.length || !requested.ok || !gkhnCountsMatch_(tickets, requested)) {
      summary.heldPartial++;
      logError("guard-recovery", "confirmation recovery held: issued tickets do not match the requested quantities; use issueMissingTickets", "attend", sid);
      return;
    }
    var to = String(tickets[0].email || "");
    if (!to || !EMAIL_RE.test(to)) { summary.failed++; return; }

    // R6: the confirmation email was already delivered and only the PDF failed.
    // Do not send the confirmation again (no duplicate delivery). Regenerate the
    // PDF independently and record it for the team.
    var emailRow = rows.filter(function (r) { return r.channel === "email"; })[0];
    if (emailRow && emailRow.state === "SENT") {
      var pdfRows = failedRows.filter(function (r) { return r.channel === "pdf"; });
      var pdfOnly = buildTicketEmail(tickets);
      var made = false;
      if (pdfOnly.attachments && pdfOnly.attachments.length) {
        try {
          var saved = DriveApp.createFile(pdfOnly.attachments[0]);
          saved.setName("GKHN-recovered-tickets-" + sid + ".pdf");
          made = true;
        } catch (err) {
          logError("guard-recovery-pdf-save", String(err), "attend", sid);
        }
      }
      var t0 = new Date();
      pdfRows.forEach(function (r) {
        sheet.getRange(r.row, 3).setValue(made ? "PDF_REGENERATED_FOR_TEAM" : "FAILED");
        sheet.getRange(r.row, 4).setValue(r.attempts + 1);
        sheet.getRange(r.row, 5).setValue(t0);
        sheet.getRange(r.row, 7).setValue(t0);
      });
      if (made) summary.pdfRegenerated = (summary.pdfRegenerated || 0) + 1; else summary.failed++;
      logError("guard-recovery-pdf", made
        ? "PDF regenerated for the team; confirmation email already delivered, not resent"
        : "PDF could not be regenerated", "attend", sid);
      return;
    }

    failedRows.forEach(function (r) { sheet.getRange(r.row, 3).setValue("SENDING"); });
    var enrich = buildTicketEmail(tickets);
    var pdfOk = !!(enrich.attachments && enrich.attachments.length);
    var sent = false;
    if (pdfOk) {
      try {
        var body = ATTEND_CONFIRMATION + "\n\nTicket numbers:\n" +
          tickets.map(function (t) { return t.number + " - " + (t.event || "March and Rally"); }).join("\n");
        var mailOptions = { name: SENDER_NAME };
        if (enrich.htmlBody) mailOptions.htmlBody = enrich.htmlBody;
        if (enrich.inlineImages) mailOptions.inlineImages = enrich.inlineImages;
        mailOptions.attachments = enrich.attachments;
        MailApp.sendEmail(to, ATTEND_CONFIRMATION.split("\n")[0].trim(), body, mailOptions);
        sent = true;
      } catch (err) {
        logError("guard-recovery-email", String(err), "attend", sid);
      }
    } else {
      logError("guard-recovery-pdf", "PDF could not be generated; complete confirmation not sent", "attend", sid);
    }
    var now = new Date();
    failedRows.forEach(function (r) {
      sheet.getRange(r.row, 3).setValue(sent ? "SENT" : "FAILED");
      sheet.getRange(r.row, 4).setValue(r.attempts + 1);
      sheet.getRange(r.row, 5).setValue(now);
      sheet.getRange(r.row, 7).setValue(now);
    });
    if (sent) summary.sent++; else summary.failed++;
  });
  return summary;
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

/**
 * R4: bounded reconciliation of stale IN_PROGRESS ledger rows (editor only).
 * A row is stale when it has been IN_PROGRESS for at least 15 minutes (longer
 * than the Apps Script execution limit). For each stale row, at most 50 per run:
 * - Submissions RECEIVED and ticket counts match: COMPLETED. Delivery state is
 *   read from the Delivery Log, Resends and Errors.
 * - Submissions RECEIVED and ticket counts differ: ALLOCATION_MISMATCH (review;
 *   V5 issueMissingTickets handles a shortfall).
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
    if (recorded) {
      var tickets = gkhnFullTicketsForSubmission_(sid);
      var req = gkhnRequestedQuantities_(sid);
      state = (req.ok && gkhnCountsMatch_(tickets, req)) ? "COMPLETED" : "ALLOCATION_MISMATCH";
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
    sheet.getRange(i + 1, 7).setValue(JSON.stringify({ reconciled: true, delivery: gkhnDeliveryStateFor_(sid) }));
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
 * R8: the team marks an administrative recovery record as reconciled after it
 * has either entered the registration by hand or decided to discard it.
 * decision: "entered" (registration now in Submissions) or "discarded".
 * Only RECOVERY_PENDING rows can be released. "discarded" allows one new
 * attempt with the same request key; "entered" treats the key as completed.
 */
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
