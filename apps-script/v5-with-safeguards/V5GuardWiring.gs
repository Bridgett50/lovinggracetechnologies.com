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
 * Fail-open: if the guard itself throws, the request goes to V5 unchanged
 * (duplicate protection is skipped for that request and an Errors row says so).
 */

function doPost(e) {
  var ctx = null;
  try {
    ctx = gkhnGuardEnter_(e);
  } catch (err) {
    ctx = null;
    try { logError("guard-enter", "safeguard skipped: " + String(err), "attend", ""); } catch (ignore) {}
  }
  if (ctx && ctx.stop) return ctx.page;

  var observe = ctx ? { mails: [], pdfs: 0 } : null;
  var out;
  try {
    out = gkhnV5DoPost_(e, observe);
  } catch (err) {
    if (ctx) { try { gkhnGuardExit_(ctx, null, observe, true); } catch (ignore) {} }
    throw err;
  }
  if (ctx) {
    try { gkhnGuardExit_(ctx, out, observe, false); } catch (err) {
      try { logError("guard-exit", "safeguard outcome not recorded: " + String(err), "attend", ctx.submissionId); } catch (ignore) {}
    }
  }
  return out;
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
  var p = (e && e.parameter) || {};
  var all = (e && e.parameters) || {};
  if (p._form !== "attend") return null;
  if (p._honey) return null; // V5 honeypot path unchanged
  var form = FORMS[p._form];
  if (!form || p._token !== FORM_TOKEN || p._next !== form.next) return null; // V5 contract path unchanged

  var q = gkhnAttendQuantities_(all);
  if (!q.valid) return null; // V5 INCOMPLETE path records and forwards it

  // Same email test as V5: a confirmation form without a usable email is not
  // accepted by V5, so it is not reserved here either.
  var email = "";
  for (var key in all) {
    if (/email/i.test(key) && !email) {
      var val = gkhnValues_(all, key).join(", ");
      if (EMAIL_RE.test(val)) email = val;
    }
  }
  if (form.requireEmail && !email) return null;

  var services = gkhnGuardServices_();
  if (!services.props.getProperty("GKHN_FINGERPRINT_KEY")) {
    logError("guard-config", "GKHN_FINGERPRINT_KEY script property not set; duplicate protection skipped", "attend", "");
    return null;
  }

  // Placeholder until V5 creates the real submission ID (shared through
  // observe). The ledger row is re-pointed to the V5 ID after V5 returns.
  var submissionId = "guard-pending-" + Utilities.getUuid();
  var view = gkhnCloneEvent_(e);
  view.parameters.tickets_vigil = [String(q.vigil)];
  view.parameters.tickets_march = [String(q.march)];
  delete view.parameters.tickets; // legacy representation already mapped above

  // Participation-label reconciliation. Only rewrite when the request is
  // valid apart from labels; otherwise V5 handles it as before.
  var submittedLabels = gkhnValues_(all, "participation") || [];
  var rec = GkhnSafeguards.reconcileParticipation({ participation: submittedLabels }, { vigil: q.vigil, march: q.march });
  // The guard module treats blank labels as a mismatch. Give the guard's own
  // copy of the request the canonical labels so blank labels do not disable
  // duplicate protection. The request passed to V5 is not changed for blank
  // labels: they are not a contradiction and the stored record stays as sent.
  // Only labels that contradict the quantities are replaced in the V5 request.
  if (!rec.ok && submittedLabels.length === 0) {
    view.parameters.participation = rec.canonical.slice();
  }
  if (!rec.ok && submittedLabels.length > 0) {
    var canonical = rec.canonical.slice();
    view.parameters.participation = canonical.slice();
    e.parameters = e.parameters || {};
    e.parameters.participation = canonical.slice();
    if (e.parameter && e.parameter.participation !== undefined) {
      e.parameter.participation = canonical.length ? canonical[0] : "";
    }
    logError("guard-participation", "participation labels reconciled to quantities (submitted " +
      submittedLabels.length + ", canonical " + canonical.length + ")", "attend", submissionId);
  }

  var guard = GkhnSafeguards.beginRegistration(view.parameters, services, { submissionId: submissionId, releaseAfterReserve: true });
  if (!guard.proceed) {
    var code = guard.response && guard.response.code;
    if (guard.duplicate) {
      // Completed earlier: answer without calling V5. No second record,
      // ticket or email.
      return { stop: true, page: resultPage(form.next, "success") };
    }
    if (code === "REQUEST_IN_PROGRESS" || code === "BUSY_TRY_AGAIN" ||
        code === "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_DATA" || code === "REQUEST_NEEDS_REVIEW") {
      return { stop: true, page: resultPage(form.next, "error") };
    }
    // Validation differences between the guard and V5: let V5 decide.
    return null;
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
    outcome = { allocated: false };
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
 * Manual retry for confirmations that failed after tickets were issued.
 * Run from the Apps Script editor only. Never scheduled, never issues tickets.
 *
 * For each Delivery Log row with channel "email" and state FAILED (at most
 * MAX attempts):
 * - If this submission has issued tickets, V5 resendTicket is called for the
 *   first one. V5 resendTicket sends that ONE ticket, not every ticket of the
 *   registration, so the Delivery Log records the outcome as
 *   RESENT_ONE_TICKET for the team to check before marking the Resends row
 *   DONE. The row is not marked SENT automatically.
 * - If no ticket was issued, nothing is sent (V5 issueMissingTickets is the
 *   recovery for that case).
 * Rows in state UNKNOWN are never retried.
 *
 * The guard does not hold the script lock here: V5 resendTicket takes the
 * script lock itself and script locks are not re-entrant.
 */
function gkhnRetryFailedConfirmationEmails() {
  var sheet = gkhnGuardSheet_("Delivery Log", GkhnSafeguards.DELIVERY_HEADERS);
  var values = sheet.getDataRange().getValues();
  var summary = { checked: 0, resentOneTicket: 0, failed: 0, noTickets: 0, exhausted: 0 };
  for (var i = 1; i < values.length; i++) {
    var submissionId = String(values[i][0] || "");
    var channel = String(values[i][1] || "");
    var state = String(values[i][2] || "");
    var attempts = Number(values[i][3] || 0);
    if (!submissionId || channel !== "email" || state !== "FAILED") continue;
    summary.checked++;
    if (attempts >= 5) { summary.exhausted++; continue; }
    var t = gkhnTicketsForSubmission_(submissionId);
    var outcome;
    if (!t.mine.length) {
      summary.noTickets++;
      continue;
    }
    var r = resendTicket(t.mine[0].number);
    if (r === "RESENT") { outcome = "RESENT_ONE_TICKET"; summary.resentOneTicket++; }
    else { outcome = "FAILED"; summary.failed++; }
    var now = new Date();
    sheet.getRange(i + 1, 3).setValue(outcome);
    sheet.getRange(i + 1, 4).setValue(attempts + 1);
    sheet.getRange(i + 1, 5).setValue(now);
    sheet.getRange(i + 1, 7).setValue(now);
  }
  return summary;
}
