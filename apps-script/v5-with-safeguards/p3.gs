// GKHN SAFEGUARD WIRING (non-production): renamed from doPost to
// gkhnV5DoPost_. The body below is unchanged. The public doPost
// entry point is now in V5GuardWiring.gs and calls this function.
function gkhnV5DoPost_(e, observe) {
  var p = (e && e.parameter) || {};
  var all = (e && e.parameters) || {};
  var form = FORMS[p._form] || null;
  var homeNext = form ? form.next : FALLBACK_NEXT;
  var submissionId = Utilities.getUuid();
  // GKHN SAFEGUARD WIRING: share this submission ID with the guard.
  if (observe) observe.submissionId = submissionId;
  // GKHN SAFEGUARD WIRING (R4): tell the guard the real submission ID
  // before any row is written, so a ledger row left IN_PROGRESS by a
  // stopped execution can still be matched to this submission.
  if (observe && typeof observe.onSubmissionId === "function") {
    try { observe.onSubmissionId(submissionId); } catch (ignore) {}
  }

  // Honeypot: a bot filled the invisible field. Act as if it worked;
  // the hit is logged (capped) with its submission ID.
  if (p._honey) {
    logRejection("honeypot filled for _form=" + (p._form || "(missing)"), submissionId);
    return resultPage(homeNext, "success");
  }

  // Contract checks: known form, matching token, exact registered
  // return destination. Failures send nothing and are logged (capped).
  if (!form || p._token !== FORM_TOKEN || p._next !== form.next) {
    logRejection("contract check failed for _form=" + (p._form || "(missing)"), submissionId);
    return resultPage(homeNext, "error");
  }

  // Submission data: only the form's registered fields, in the form's
  // own order. Unregistered fields are dropped and counted, never
  // stored or mailed. Sizes are measured on the ORIGINAL values
  // before anything is cut (Finding 39): an oversize field or
  // submission is marked INCOMPLETE below, never silently truncated
  // and presented as successful. Only the record copy of an already
  // oversize field is shortened, and it carries a labeled marker
  // stating the original size.
  var spec = FIELDS[p._form];
  var rows = [];
  var visitorEmail = "";
  var emailAttempt = "";
  var totalChars = 0;
  var oversize = [];
  spec.fields.forEach(function (name) {
    var values = all[name];
    if (!values) return;
    var original = values.join(", ");
    totalChars += original.length;
    var fieldOversize = false;
    if (values.length > MAX_VALUES_PER_FIELD) {
      oversize.push("field '" + name + "' carries " + values.length +
        " values (limit " + MAX_VALUES_PER_FIELD + ")");
      fieldOversize = true;
    }
    for (var vi = 0; vi < values.length; vi++) {
      if (values[vi].length > MAX_VALUE_CHARS) {
        oversize.push("field '" + name + "' carries a value of " +
          values[vi].length + " characters (limit " + MAX_VALUE_CHARS + ")");
        fieldOversize = true;
        break;
      }
    }
    var shown = original;
    if (fieldOversize) {
      shown = values.slice(0, MAX_VALUES_PER_FIELD).join(", ");
      if (shown.length > MAX_VALUE_CHARS) shown = shown.substring(0, MAX_VALUE_CHARS);
      shown += " [TRUNCATED IN THIS RECORD — the original field content was " +
        original.length + " characters in " + values.length +
        " value(s); the submission is marked INCOMPLETE]";
    }
    rows.push([name, shown]);
    if (/email/i.test(name)) {
      if (!emailAttempt) emailAttempt = original;
      if (!visitorEmail && EMAIL_RE.test(original)) visitorEmail = original;
    }
  });
  var dropped = 0;
  for (var key in all) {
    if (key.charAt(0) !== "_" && spec.fields.indexOf(key) === -1) dropped++;
  }
  if (dropped > 0) {
    logError("fields-discarded", dropped + " unregistered field(s) dropped", p._form, submissionId);
  }
  var table = rows.map(function (r) { return r[0] + ": " + r[1]; }).join("\n");

  // Rate limits (best-effort counters under a lock; the daily mail
  // quota behind them is the hard ceiling).
  if (rateLimited(visitorEmail || emailAttempt)) {
    logRejection("rate limit reached for form " + p._form, submissionId);
    return resultPage(form.next, "error");
  }

  // A confirmation form without a usable email address cannot be
  // accepted: the confirmation is the deliverable (for Attend, the
  // free ticket). The attempt is still recorded and forwarded so the
  // team loses nothing, and the visitor is told only what is true:
  // "passed to the team" when the notice arrived, "recorded for the
  // team" when only the sheet row exists, the plain error otherwise.
  if (form.requireEmail && !visitorEmail) {
    var loggedBad = logSubmission(form, "NOT ACCEPTED — no valid email", emailAttempt, rows, submissionId);
    var notifiedBad = false;
    try {
      MailApp.sendEmail(NOTIFY_TO, form.subject,
        "NOT ACCEPTED — the visitor's email address was missing or invalid, so no confirmation could be sent. Submission ID: " + submissionId + "\nThe submission as received:\n\n" + table,
        { name: SENDER_NAME });
      notifiedBad = true;
    } catch (err) { logError("notify-rejected", String(err), p._form, submissionId); }
    if (notifiedBad) return resultPage(form.next, "email");
    if (loggedBad) return resultPage(form.next, "email-recorded");
    return resultPage(form.next, "error");
  }

  // Required fields (the same ones the form's HTML requires), the
  // per-field size limits, and the total size cap — all measured on
  // the original values. A real browser enforces the required fields
  // before submitting, so a failure here means a hand-made post or
  // genuinely oversize content: it is recorded as INCOMPLETE,
  // forwarded to the team, and never confirmed.
  // The Attend ticket quantity (v3.8, gate 4): the submitted
  // value must be an integer string from 1 to 6; the form's own
  // select is never trusted. Anything else follows the INCOMPLETE
  // path below (recorded, forwarded, never confirmed).
  // The Attend ticket quantities (v3.9, per-event): the form
  // sends tickets_vigil and tickets_march, each an integer from
  // 0 to 6, at least 1 in total; the form's own selects are never
  // trusted. A stale cached page sends only the legacy "tickets"
  // value, which maps to the March and Rally BEFORE required-
  // field validation runs (design correction 2). Both
  // representations in one submission are ambiguous and follow
  // the INCOMPLETE path below, as does any invalid quantity.
  var ticketsRaw = "";
  var ticketsQty = 0;
  var vigilQty = 0, marchQty = 0;
  var invalidQty = false;
  if (p._form === "attend") {
    var rawV = null, rawM = null, rawL = null;
    for (var ti = 0; ti < rows.length; ti++) {
      if (rows[ti][0] === "tickets_vigil") rawV = rows[ti][1].trim();
      if (rows[ti][0] === "tickets_march") rawM = rows[ti][1].trim();
      if (rows[ti][0] === "tickets") rawL = rows[ti][1].trim();
    }
    if ((rawV !== null || rawM !== null) && rawL !== null) {
      invalidQty = true; ticketsRaw = "mixed legacy and per-event quantities";
    } else if (rawV !== null || rawM !== null) {
      if (rawV === null || rawM === null || !/^[0-6]$/.test(rawV) || !/^[0-6]$/.test(rawM)) {
        invalidQty = true; ticketsRaw = "vigil='" + rawV + "' march='" + rawM + "'";
      } else {
        vigilQty = parseInt(rawV, 10);
        marchQty = parseInt(rawM, 10);
        if (vigilQty + marchQty < 1) { invalidQty = true; ticketsRaw = "zero tickets requested"; }
      }
    } else if (rawL) {
      if (/^[1-6]$/.test(rawL)) { marchQty = parseInt(rawL, 10); ticketsRaw = rawL; }
      else { invalidQty = true; ticketsRaw = rawL; }
    } else {
      invalidQty = true; ticketsRaw = "(no ticket quantity submitted)";
    }
    ticketsQty = vigilQty + marchQty;
  }
  var missing = spec.required.filter(function (name) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i][0] === name) return !rows[i][1].trim();
    }
    return true;
  });
  if (missing.length > 0 || totalChars > MAX_TOTAL_CHARS || oversize.length > 0 || invalidQty) {
    var why = missing.length > 0
      ? "missing required field(s): " + missing.join(", ")
      : invalidQty
      ? "invalid ticket quantity: '" + ticketsRaw + "' (per-event counts must be integers from 0 to 6, at least 1 in total)"
      : (oversize.length > 0
          ? "oversized content — " + oversize.join("; ")
          : "submission exceeds the size limit (" + totalChars + " characters)");
    var incLogged = logSubmission(form, "INCOMPLETE — " + why, visitorEmail || emailAttempt, rows, submissionId);
    var incNotified = false;
    try {
      MailApp.sendEmail(NOTIFY_TO, form.subject,
        "INCOMPLETE submission (" + why + "). Submission ID: " + submissionId + "\nThe submission as received:\n\n" + table,
        { name: SENDER_NAME });
      incNotified = true;
    } catch (err) { logError("notify-incomplete", String(err), p._form, submissionId); }
    // A purely oversize submission gets its own page explaining the
    // limit and asking for a shortened resubmission; a missing-field
    // failure keeps the plain error page. The oversize page follows
    // what actually happened (Finding 5): "passed to the team" only
    // when the notification went out, "recorded for the team" when
    // only the sheet row exists, the plain error when neither did.
    var sizeOnly = missing.length === 0 && (oversize.length > 0 || totalChars > MAX_TOTAL_CHARS);
    if (!sizeOnly) return resultPage(form.next, "error");
    if (incNotified) return resultPage(form.next, "oversize");
    if (incLogged) return resultPage(form.next, "oversize-recorded");
    return resultPage(form.next, "error");
  }

  // Record first: the sheet row survives any email failure below.
  // The write result is CHECKED (Finding 38): if the registration
  // record does not exist, the visitor never sees an ordinary
  // success page. The notification email becomes the recovery record
  // (it carries the submission ID and the full submission, flagged
  // RECORDING FAILED), an owed confirmation is queued for resend,
  // and the visitor gets the truthful record-failed page.
  var logged = logSubmission(form, "RECEIVED", visitorEmail, rows, submissionId);
  if (!logged) {
    logError("record-failed", "sheet write failed on the RECEIVED path", p._form, submissionId);
    var recovered = false;
    try {
      MailApp.sendEmail(NOTIFY_TO, "RECORDING FAILED — " + form.subject,
        "The submissions sheet write FAILED for this submission; this email is its recovery record.\n\nTo recover:\n1. Enter this registration into the Submissions sheet manually, keeping the submission ID below on the row.\n2. If this form has a registered confirmation, send that form's registered confirmation text to the visitor after entering the registration — the visitor was told it will follow once the registration is entered.\nUse the submission ID to match this email with any resend-queue entry for the same submission.\n\nSubmission ID: " + submissionId + "\n\n" + table,
        { name: SENDER_NAME });
      recovered = true;
    } catch (err) { logError("record-failed-notify", String(err), p._form, submissionId); }
    if (form.confirmation && visitorEmail) {
      queueResend(form, visitorEmail, submissionId, "registration record write failed; confirmation held for resend once the record is entered");
    }
    return resultPage(form.next, recovered ? "record-failed" : "error");
  }

  // The Attend tickets (v3.8): issued by the independent
  // allocator after the Submissions row is written, before the
  // quota branches so every recorded outcome can show them.
  var ticketsArr = [];
  ticketsArr.requested = 0;
  var ticket = null;
  if (p._form === "attend") {
    var regName = "", regCity = "", regState = "", regPlace = "";
    rows.forEach(function (r) {
      if (r[0] === "name") regName = r[1];
      if (r[0] === "city") { regCity = r[1]; regPlace = r[1]; }
      if (r[0] === "state") { regState = r[1]; regPlace = regPlace ? regPlace + ", " + r[1] : r[1]; }
    });
    // Backfill any pre-v3.7 tickets into the Ticket List once,
    // then issue this registration's tickets.
    backfillTicketList();
    var issuance = issueTickets(submissionId, vigilQty, marchQty,
      { name: regName, place: regPlace, city: regCity, state: regState }, visitorEmail);
    ticketsArr = issuance.issued;
    ticketsArr.requested = issuance.requested;
    ticketsArr.reqVigil = issuance.requestedVigil;
    ticketsArr.reqMarch = issuance.requestedMarch;
    if (ticketsArr.length > 0) ticket = ticketsArr[0];
    // GKHN SAFEGUARD WIRING: share the issued tickets with the guard.
    if (observe) observe.tickets = ticketsArr;
    if (ticketsArr.length < issuance.requested) {
      // Partial or zero issuance (gate 4): the recovery record and
      // the ISSUANCE_RECOVERY alert go out now; every page and
      // email below is built only from tickets actually issued.
      var issuedNumbers = ticketsArr.map(function (t) { return t.number; });
      var alertSent = sendIssuanceAlert(submissionId, issuance.requested, issuedNumbers, visitorEmail);
      if (ticketsArr.length === 0) {
        // Zero issuance: no confirmation email can carry tickets
        // that do not exist. The team notification still goes out
        // (best effort), a Resends row records the held
        // confirmation, and the visitor is told the truth.
        try {
          MailApp.sendEmail(NOTIFY_TO, form.subject,
            "A submission was received from the march website. Submission ID: " + submissionId + "\n\n" + table +
            "\n\nNOTE: ticket issuance failed for this registration (see the ISSUANCE_RECOVERY record). Run issueMissingTickets with the submission ID to issue the tickets.",
            { name: SENDER_NAME, replyTo: visitorEmail });
        } catch (err) { logError("notify-zero-issuance", String(err), p._form, submissionId); }
        queueResendRow(form, visitorEmail, submissionId, "ticket issuance failed; confirmation held until issueMissingTickets runs");
        return resultPage(form.next, alertSent ? "confirmation" : "confirmation-unalerted");
      }
    }
  }

  // Quota: never start a send the account cannot finish. A failed
  // quota reading is logged and the sends themselves decide the page.
  var remaining = -1;
  try { remaining = MailApp.getRemainingDailyQuota(); }
  catch (err) { logError("quota-check", String(err), p._form, submissionId); }
  if (remaining === 0) {
    // Finding 2: the registration IS recorded. No email can go out,
    // so the resend is queued as a sheet row only (no alert email),
    // the failure is logged, and the visitor is told the truth: the
    // registration stands, the confirmation has not been sent yet.
    logError("quota", "daily quota exhausted before notification", p._form, submissionId);
    if (form.confirmation && visitorEmail) {
      var zRow = queueResendRow(form, visitorEmail, submissionId, "daily mail quota exhausted; confirmation held for manual send");
      if (ticket) return ticketPage(form.next, ticketsArr, zRow > 0 ? "queued" : "none");
      return resultPage(form.next, zRow > 0 ? "recorded" : "recorded-confirmation-pending");
    }
    if (ticket) return ticketPage(form.next, ticketsArr, "none");
    return resultPage(form.next, "recorded-not-notified");
  }

  // Finding 4: exactly one recipient left and a confirmation owed.
  // One combined email to the march inbox carries the notification
  // AND the resend alert; the Resends row is written first and its
  // alert outcome recorded from that single send.
  if (remaining === 1 && form.confirmation && visitorEmail) {
    var combinedRow = queueResendRow(form, visitorEmail, submissionId, "daily quota left room for one email; confirmation held for manual send");
    var combinedTail = combinedRow > 0
      ? "\n\nCONFIRMATION NOT SENT — the daily mail quota left room for this one email only. The visitor's confirmation for this submission is queued in the Resends sheet and must be sent by hand."
      : "\n\nCONFIRMATION NOT SENT — the daily mail quota left room for this one email only, and the Resends sheet row could not be written, so THIS EMAIL is the resend record. Send this form's registered confirmation text to the visitor (" + visitorEmail + ") from this inbox by hand.";
    var combinedSent = false;
    try {
      MailApp.sendEmail(NOTIFY_TO, form.subject,
        "A submission was received from the march website. Submission ID: " + submissionId + "\n\n" + table + combinedTail,
        { name: SENDER_NAME });
      combinedSent = true;
    } catch (err) { logError("notify-combined", String(err), p._form, submissionId); }
    if (combinedRow > 0) setResendAlertOutcome(combinedRow, combinedSent, form, submissionId);
    if (!combinedSent) {
      if (ticket) return ticketPage(form.next, ticketsArr, combinedRow > 0 ? "queued" : "none");
      return resultPage(form.next, combinedRow > 0 ? "recorded" : "recorded-confirmation-pending");
    }
    if (ticket) return ticketPage(form.next, ticketsArr, "queued");
    return resultPage(form.next, "confirmation");
  }

  // Notification to the march inbox, reply-to set to the visitor.
  // Finding 6: if this send fails, the registration still stands in
  // the sheet and the failure is logged to the Errors sheet as the
  // team's recovery record — the visitor's flow continues to their
  // confirmation instead of being told the registration failed.
  var notified = false;
  try {
    var options = { name: SENDER_NAME };
    if (visitorEmail) options.replyTo = visitorEmail;
    MailApp.sendEmail(NOTIFY_TO, form.subject,
      "A submission was received from the march website. Submission ID: " + submissionId + "\n\n" + table, options);
    notified = true;
  } catch (err) {
    logError("notify", String(err), p._form, submissionId);
  }

  // Confirmation to the visitor, from the registry text only — the
  // visitor never receives the submission table (v3.5); the table
  // goes only to the organizing team in the notification above. A
  // failure (or quota leaving no room) queues a resend and alerts the
  // march inbox; the visitor is told the team was alerted only when
  // that alert actually went out.
  if (form.confirmation) {
    try {
      var firstLine = form.confirmation.split("\n")[0].trim();
      var confirmSubject = (firstLine && firstLine.length <= 80)
        ? firstLine : "God Knew Her Name March on Washington";
      var body = form.confirmation;
      var mailOptions = { name: SENDER_NAME };
      if (ticketsArr.length > 0) {
        // v3.8 (gate 8): the approved confirmation text is
        // unchanged; a separated ticket-number block is appended,
        // one line per issued ticket. The HTML body carries every
        // issued ticket and the PDF one ticket per page; each
        // enrichment degrades on its own inside buildTicketEmail,
        // so a failure there never stops this send.
        body += "\n\nTicket numbers:\n" + ticketsArr.map(function (t) { return t.number + " — " + (t.event || "March and Rally"); }).join("\n");
        if (ticketsArr.requested && ticketsArr.length < ticketsArr.requested) {
          body += "\n\n" + requestedSentence(ticketsArr.reqVigil, ticketsArr.reqMarch) + " " + ticketsArr.length +
            (ticketsArr.length === 1 ? " was" : " were") +
            " issued above. The organizing team has been notified and will send the remaining ticket(s). " +
            "You do not need to register again.";
        }
        var enrich = buildTicketEmail(ticketsArr);
        if (enrich.htmlBody) mailOptions.htmlBody = enrich.htmlBody;
        if (enrich.inlineImages) mailOptions.inlineImages = enrich.inlineImages;
        if (enrich.attachments) mailOptions.attachments = enrich.attachments;
      }
      MailApp.sendEmail(visitorEmail, confirmSubject, body, mailOptions);
      // GKHN SAFEGUARD WIRING: observe the visitor confirmation outcome.
      if (observe) observe.mails.push({ to: String(visitorEmail), ok: true, attachments: !!(mailOptions && mailOptions.attachments) });
    } catch (err) {
      if (observe) observe.mails.push({ to: String(visitorEmail), ok: false, error: String(err) });
      logError("confirmation-failed", String(err), p._form, submissionId);
      var alertedF = queueResend(form, visitorEmail, submissionId, "confirmation send failed: " + String(err));
      if (ticket && (alertedF || ticketDownloadPilotEnabled_())) return ticketPage(form.next, ticketsArr, alertedF ? "queued" : "none");
      return resultPage(form.next, alertedF ? "confirmation" : "confirmation-unalerted");
    }
  }

  if (ticket) return ticketPage(form.next, ticketsArr, "sent");
  // A form with no visitor confirmation lives or dies by its team
  // notification: never show the success page when that send failed.
  if (!form.confirmation && !notified) return resultPage(form.next, "recorded-not-notified");
  return resultPage(form.next, "success");
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.captain === "1") return gkhnBusCaptainPage_();
  // The claim page (v3.8, gate 2): ?t=<ticket number>&k=<claim
  // key> opens that ticket's registration record. Every failure —
  // unknown number, empty stored key, mismatch, or more than one
  // row carrying the number — returns the same generic page. A
  // visit with no parameters keeps the v3.7 informational
  // behavior, so ordinary visits to the web app address are
  // unchanged.
  var hasT = Object.prototype.hasOwnProperty.call(p, "t");
  var hasK = Object.prototype.hasOwnProperty.call(p, "k");
  if (hasT || hasK) {
    try {
      var sh = ticketListSheet();
      var rows = readTicketListRows(sh);
      var match = null;
      var count = 0;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].number === String(p.t || "")) { match = rows[i]; count++; }
      }
      if (count === 1 && match.key && String(p.k || "") === match.key) {
        return claimPage(match);
      }
    } catch (err) {
      logError("claim-page", String(err), "attend", "");
    }
    return ticketNotFoundPage();
  }
  return HtmlService.createHtmlOutput(
    "<p>This address receives form submissions from the God Knew Her Name " +
    "March on Washington website. It does not display a page.</p>");
}

// ---- rate limiting (CacheService counters, one-hour windows) ----
// Counter updates run under the script lock so simultaneous executions
// cannot read the same value and overwrite each other. The counters
// are best-effort (a cache can evict); the hard ceiling behind them
// is the account's daily mail quota. If the lock cannot be acquired,
// the submission proceeds uncounted rather than blocking a visitor.
function rateLimited(emailKey) {
  var lock = LockService.getScriptLock();
  var held = false;
  try { lock.waitLock(10000); held = true; } catch (err) {}
  if (!held) return false;
  try {
    var cache = CacheService.getScriptCache();
    var total = Number(cache.get("rl_total") || 0) + 1;
    cache.put("rl_total", String(total), 3600);
    if (total > RATE_TOTAL_PER_HOUR) return true;
    if (emailKey) {
      var k = "rl_" + emailKey.toLowerCase();
      var n = Number(cache.get(k) || 0) + 1;
      cache.put(k, String(n), 3600);
      if (n > RATE_PER_EMAIL_PER_HOUR) return true;
    }
    return false;
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}
