function logRejection(detail, submissionId) {
  var lock = LockService.getScriptLock();
  var held = false;
  try { lock.waitLock(10000); held = true; } catch (err) {}
  if (!held) return;
  try {
    var cache = CacheService.getScriptCache();
    var n = Number(cache.get("rejlog") || 0) + 1;
    cache.put("rejlog", String(n), 3600);
    if (n <= REJECTION_LOG_PER_HOUR) logError("rejected", detail, "", submissionId || "");
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

// ---- the log book ----
function logBook() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty("LOG_SHEET_ID");
  var ss = null;
  if (id) {
    try { ss = SpreadsheetApp.openById(id); } catch (err) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create("GKHN Website Form Submissions");
    props.setProperty("LOG_SHEET_ID", ss.getId());
  }
  return ss;
}

function sanitize(value) {
  var s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

// Writes one submission row and returns true only when the row was
// actually written. The lock is mandatory: if it cannot be acquired
// there is no unlocked write, and the caller learns the write failed
// (the notification email then stands as the record, and an Errors
// row says so). Field names are sanitized as well as values before
// either becomes sheet content.
function logSubmission(form, status, visitorEmail, rows, submissionId) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); }
  catch (err) {
    logError("sheet-lock", String(err), form.subject, submissionId);
    return 0;
  }
  try {
    var ss = logBook();
    var sh = ss.getSheetByName("Submissions") || ss.insertSheet("Submissions");
    var lastCol = Math.max(sh.getLastColumn(), 5);
    var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0];
    if (!headers[0]) headers = ["Timestamp", "Submission ID", "Form", "Status", "Visitor email"];
    var colOf = Object.create(null);
    headers.forEach(function (h, i) { if (h) colOf[h] = i; });
    var RESERVED = { "Timestamp": 1, "Submission ID": 1, "Form": 1, "Status": 1, "Visitor email": 1 };
    var clean = rows.map(function (r) {
      var h = sanitize(r[0]);
      if (RESERVED[h]) h = "Field: " + h;
      return [h, sanitize(r[1])];
    });
    clean.forEach(function (r) {
      if (!(r[0] in colOf)) {
        colOf[r[0]] = headers.length;
        headers.push(r[0]);
      }
    });
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    var out = new Array(headers.length).fill("");
    out[0] = new Date();
    out[1] = submissionId;
    out[2] = form.subject;
    out[3] = status;
    out[4] = visitorEmail;
    clean.forEach(function (r) { out[colOf[r[0]]] = r[1]; });
    sh.appendRow(out);
    return sh.getLastRow();
  } catch (err) {
    logError("sheet", String(err), form.subject, submissionId);
    return 0;
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

function logError(stage, detail, formKey, submissionId) {
  try {
    var ss = logBook();
    var sh = ss.getSheetByName("Errors") || ss.insertSheet("Errors");
    if (sh.getLastRow() === 0) sh.appendRow(["Timestamp", "Stage", "Detail", "Form", "Submission ID"]);
    sh.appendRow([new Date(), stage, String(detail).substring(0, 300), formKey, submissionId || ""]);
  } catch (err) { /* the error log itself must never throw */ }
}

// The resend queue: a durable row the team works by hand (open the
// Resends sheet, send the form's registered confirmation text to the
// visitor from the march inbox, mark the row DONE), plus an alert
// email to the march inbox. Returns true only when the alert email
// actually went out, so the visitor page can say "alerted" honestly.
// Failure observability (Finding 40): if the queue row cannot be
// written, the failure is logged AND the alert email declares itself
// the fallback resend record, so the resend is worked from the email
// instead of being lost. If the alert-outcome write-back fails, that
// failure is logged too (the row may stay PENDING; the alert email
// remains the record of what was sent).
// Writes the Resends row only (no email). Returns the row number,
// or 0 when the row could not be written. Used by queueResend and
// by the quota paths, where no alert email can be sent.
function queueResendRow(form, visitorEmail, submissionId, reason) {
  var lock = LockService.getScriptLock();
  var held = false;
  try { lock.waitLock(30000); held = true; } catch (err) { logError("resend-lock", String(err), form.subject, submissionId); }
  if (!held) return 0;
  try {
    var ss = logBook();
    var sh = ss.getSheetByName("Resends") || ss.insertSheet("Resends");
    if (sh.getLastRow() === 0) sh.appendRow(["Timestamp", "Submission ID", "Form", "Visitor email", "Reason", "Alert sent", "Status"]);
    sh.appendRow([new Date(), submissionId, form.subject, visitorEmail, reason, "PENDING", "PENDING"]);
    return sh.getLastRow();
  } catch (err) {
    logError("resend-queue", String(err), form.subject, submissionId);
    return 0;
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

// Records the alert email's outcome in a Resends row written earlier.
function setResendAlertOutcome(rowIndex, sent, form, submissionId) {
  var lock = LockService.getScriptLock();
  var held = false;
  try { lock.waitLock(30000); held = true; } catch (err) { logError("resend-status-lock", String(err), form.subject, submissionId); }
  if (!held) return;
  try {
    var ss = logBook();
    var sh = ss.getSheetByName("Resends");
    if (sh) sh.getRange(rowIndex, 6).setValue(sent ? "SENT" : "FAILED");
  } catch (err) { logError("resend-status-update", String(err), form.subject, submissionId); }
  try { lock.releaseLock(); } catch (err) {}
}

function queueResend(form, visitorEmail, submissionId, reason) {
  var rowIndex = queueResendRow(form, visitorEmail, submissionId, reason);
  var queued = rowIndex > 0;
  var sent = false;
  try {
    var alertBody =
      "A visitor confirmation could not be sent.\n\nSubmission ID: " + submissionId +
      "\nForm: " + form.subject + "\nVisitor email: " + visitorEmail + "\nReason: " + reason;
    if (queued) {
      alertBody += "\n\nTo resend: open the GKHN Website Form Submissions sheet, Resends tab, and send this form's registered confirmation text to the visitor from this inbox, then mark the row DONE.";
    } else {
      alertBody += "\n\nNOTE: the Resends sheet row could not be written, so THIS EMAIL is the resend record. Send this form's registered confirmation text to the visitor from this inbox.";
    }
    MailApp.sendEmail(NOTIFY_TO, "CONFIRMATION FAILED — resend needed: " + form.subject,
      alertBody, { name: SENDER_NAME });
    sent = true;
  } catch (err) {
    logError("resend-alert", String(err), form.subject, submissionId);
  }
  // Write the alert's actual outcome back into the queue row.
  if (rowIndex > 0) setResendAlertOutcome(rowIndex, sent, form, submissionId);
  return sent;
}

// ---- the Ticket List and ticket issuance (v3.8) ----
// One row per issued Attend ticket in the log book's "Ticket List"
// sheet — the printable spreadsheet the team prints and checks
// people in against at the door. Columns A-G are the v3.7 list;
// column H carries the Submission ID and column I the claim key,
// both outside the printed check-in area (gate 7). Ticket numbers
// come ONLY from the independent allocator below, never from a
// Submissions row (gate 1). The Submissions sheet remains the
// registration record of truth; this list is the ticket record,
// and a failure here is logged, never shown to the visitor.
var TICKET_LIST_HEADERS = ["Ticket number", "Name", "City", "State", "Email", "Registered", "Checked in", "Submission ID", "Claim key"];
var WEBAPP_URL = "https://script.google.com/macros/s/AKfycbyBfCUabmtWlxc_dDNfPzY7FfU-z00E3nAK4vD37DF5SfAefpxBOmA7eY20S_jQsZWZ/exec";

function ticketNumberForRow(rowIndex) {
  var numStr = String(rowIndex);
  if (numStr.length < 6) numStr = ("000000" + numStr).slice(-6);
  return "GKHN-" + numStr;
}

function formatTicketNumber(n) {
  var numStr = String(n);
  if (numStr.length < 6) numStr = ("000000" + numStr).slice(-6);
  return "GKHN-" + numStr;
}

// Strict parse (gate 1 safeguard): only "GKHN-" followed by digits
// counts as a ticket number; anything else is ignored, never an
// error and never part of the allocator maximum.
function parseTicketNumber(s) {
  var m = /^GKHN-(\d+)$/.exec(String(s || "").trim());
  return m ? parseInt(m[1], 10) : null;
}

function claimUrlFor(ticket) {
  return WEBAPP_URL + "?t=" + encodeURIComponent(ticket.number) + "&k=" + encodeURIComponent(ticket.key || "");
}

// A claim key is two platform UUIDs concatenated (gate 2):
// cryptographically generated and practically infeasible to
// guess. It is a bearer credential: whoever holds the ticket can
// open its claim page.
function genClaimKey(usedSet) {
  var key = "";
  do {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  } while (usedSet[key]);
  usedSet[key] = 1;
  return key;
}

function ticketListSheet() {
  var ss = logBook();
  var sh = ss.getSheetByName("Ticket List") || ss.insertSheet("Ticket List");
  if (sh.getLastRow() === 0) sh.appendRow(TICKET_LIST_HEADERS);
  // v3.8 upgrade: a v3.7 list has seven headers; append H and I
  // without moving the original seven (gate 7).
  if (sh.getLastColumn() < 9) {
    sh.getRange(1, 8).setValue("Submission ID");
    sh.getRange(1, 9).setValue("Claim key");
  }
  return sh;
}

// Reads every Ticket List row as an object. Caller holds the lock
// when the read feeds a write.
function readTicketListRows(sh) {
  var out = [];
  if (sh.getLastRow() < 2) return out;
  var ncols = sh.getLastColumn() >= 10 ? 10 : 9;
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, ncols).getValues();
  for (var i = 0; i < values.length; i++) {
    var ev = ncols === 10 ? String(values[i][9] || "").trim() : "";
    out.push({ rowIndex: i + 2, number: String(values[i][0] || ""), name: values[i][1],
      city: values[i][2], state: values[i][3], email: values[i][4],
      registered: values[i][5], checkedIn: values[i][6],
      submissionId: String(values[i][7] || ""), key: String(values[i][8] || ""),
      event: ev || EVENT_MARCH });
  }
  return out;
}

// The lock-free internal append (gate 4, correction 1): writes one
// Ticket List row and returns true only when the row was written.
// Callers MUST already hold the script lock; this helper never
// acquires it, and it is called only from lock-holding code.
function appendTicketRowLocked_(sh, ticket, visitorEmail, submissionId) {
  try {
    sh.appendRow([ticket.number, sanitize(ticket.name), sanitize(ticket.city),
      sanitize(ticket.state), sanitize(visitorEmail), new Date(), "☐",
      submissionId, ticket.key || "", ticket.event || EVENT_MARCH]);
    return true;
  } catch (err) {
    logError("ticket-list", String(err), "attend", submissionId);
    return false;
  }
}

// Issues qty tickets for one recorded registration (gate 4): one
// lock section covers allocator reconciliation and allocation
// (gate 1), claim-key generation (gate 2) and every Ticket List
// append. Returns { requested, issued: [ticket, ...] } with only
// the tickets whose rows were actually written. Numbers allocated
// to rows that fail to write are burned — a logged gap, never a
// duplicate. If the allocator's updated next value cannot be
// persisted, issuance aborts before any row is written and the
// caller takes the zero-issuance path.
// The column J guard (v3.9, design correction 5): before any
// Event value is written, the Ticket List header row must be
// exactly as expected — columns A-I matching TICKET_LIST_HEADERS
// and J1 either empty (set to "Event" here) or already "Event".
// Anything else aborts the run: nothing is overwritten and no
// ticket is issued. Caller holds the lock.
function verifyEventColumn_(sh, submissionId) {
  var head = sh.getRange(1, 1, 1, 10).getValues()[0];
  for (var c = 0; c < TICKET_LIST_HEADERS.length; c++) {
    if (String(head[c] || "") !== TICKET_LIST_HEADERS[c]) {
      logError("ticket-event-column", "header mismatch at column " + (c + 1) +
        ": found '" + head[c] + "', expected '" + TICKET_LIST_HEADERS[c] + "'", "attend", submissionId);
      try {
        MailApp.sendEmail(NOTIFY_TO, "TICKET LIST EVENT COLUMN — God Knew Her Name March on Washington",
          "Ticket issuance stopped: the Ticket List header at column " + (c + 1) + " holds '" + head[c] +
          "' where '" + TICKET_LIST_HEADERS[c] + "' was expected.\nNothing was overwritten and no ticket was issued in this run.\nSubmission ID: " + submissionId,
          { name: SENDER_NAME });
      } catch (err) { logError("ticket-event-column-alert", String(err), "attend", submissionId); }
      return false;
    }
  }
  var j1 = String(head[9] || "");
  if (j1 === "") { sh.getRange(1, 10).setValue(TICKET_EVENT_HEADER); return true; }
  if (j1 === TICKET_EVENT_HEADER) return true;
  logError("ticket-event-column", "column J header holds unexpected value '" + j1 + "'; issuance stopped", "attend", submissionId);
  try {
    MailApp.sendEmail(NOTIFY_TO, "TICKET LIST EVENT COLUMN — God Knew Her Name March on Washington",
      "Ticket issuance stopped: the Ticket List column J header holds an unexpected value ('" + j1 + "').\nNothing was overwritten and no ticket was issued in this run.\nSubmission ID: " + submissionId,
      { name: SENDER_NAME });
  } catch (err) { logError("ticket-event-column-alert", String(err), "attend", submissionId); }
  return false;
}

function issueTickets(submissionId, vigilQty, marchQty, reg, visitorEmail) {
  var qty = vigilQty + marchQty;
  var result = { requested: qty, requestedVigil: vigilQty, requestedMarch: marchQty, issued: [] };
  var lock = LockService.getScriptLock();
  var held = false;
  try { lock.waitLock(30000); held = true; }
  catch (err) { logError("ticket-issue-lock", String(err), "attend", submissionId); }
  if (!held) return result;
  try {
    var sh = ticketListSheet();
    if (!verifyEventColumn_(sh, submissionId)) return result; // abort before allocation
    var existing = readTicketListRows(sh);
    var listMax = 0;
    var usedKeys = Object.create(null);
    existing.forEach(function (r) {
      var n = parseTicketNumber(r.number);
      if (n !== null && n > listMax) listMax = n;
      if (r.key) usedKeys[r.key] = 1;
    });
    var ss = logBook();
    var sub = ss.getSheetByName("Submissions");
    var subLastRow = sub ? sub.getLastRow() : 0;
    var props = PropertiesService.getScriptProperties();
    var stored = parseInt(props.getProperty("TICKET_SEQ_NEXT") || "", 10);
    if (!(stored > 0)) stored = 0; // invalid or corrupted = unset, reconcile
    var floor = Math.max(stored, listMax + 1, subLastRow + 1);
    try {
      props.setProperty("TICKET_SEQ_NEXT", String(floor + qty));
    } catch (err) {
      logError("ticket-allocator-persist", String(err), "attend", submissionId);
      return result; // abort before any Ticket List write (gate 1)
    }
    // Vigil tickets first (chronological), then the March and
    // Rally (v3.9): each issued ticket carries its event.
    var plan = [];
    for (var vi = 0; vi < vigilQty; vi++) plan.push(EVENT_VIGIL);
    for (var mi = 0; mi < marchQty; mi++) plan.push(EVENT_MARCH);
    for (var i = 0; i < qty; i++) {
      var ticket = { number: formatTicketNumber(floor + i), name: reg.name,
        place: reg.place, city: reg.city, state: reg.state, key: genClaimKey(usedKeys),
        event: plan[i] };
      if (appendTicketRowLocked_(sh, ticket, visitorEmail, submissionId)) {
        result.issued.push(ticket);
      } else {
        logError("ticket-issue-gap", "ticket number " + ticket.number +
          " was allocated but its Ticket List row could not be written; the number is burned",
          "attend", submissionId);
      }
    }
    return result;
  } catch (err) {
    logError("ticket-issue", String(err), "attend", submissionId);
    return result;
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

// The issuance recovery record and alert (gates 4 + v3.1): an
// Errors-sheet record typed ISSUANCE_RECOVERY plus an alert email
// whose instruction is to run issueMissingTickets — never a
// standard confirmation resend, and never manual numbering.
// Returns true only when the alert email actually went out.
function sendIssuanceAlert(submissionId, requested, issuedNumbers, visitorEmail) {
  var detail = "ISSUANCE_RECOVERY requested=" + requested + " issued=" + issuedNumbers.length +
    (issuedNumbers.length ? " numbers=" + issuedNumbers.join(",") : "") +
    " email=" + visitorEmail;
  logError("ISSUANCE_RECOVERY", detail, "attend", submissionId);
  try {
    MailApp.sendEmail(NOTIFY_TO, "TICKET ISSUANCE RECOVERY — God Knew Her Name March on Washington — Individual registration",
      "Ticket issuance did not complete for a recorded registration.\n\nSubmission ID: " + submissionId +
      "\nVisitor email: " + visitorEmail +
      "\nTickets requested: " + requested +
      "\nTickets issued: " + issuedNumbers.length +
      (issuedNumbers.length ? " (" + issuedNumbers.join(", ") + ")" : "") +
      "\n\nTo recover: in the Apps Script editor, run issueMissingTickets with this submission ID. It issues exactly the missing tickets through the allocator. Do not create ticket numbers by hand.",
      { name: SENDER_NAME });
    return true;
  } catch (err) {
    logError("issuance-alert", String(err), "attend", submissionId);
    return false;
  }
}

// Recovery for any shortfall, including zero tickets issued
// (v3.1 amendment 1): counts the rows already carrying the
// Submission ID under the lock, allocates only the shortfall,
// appends those rows, and emails the registrant the newly issued
// tickets. An over-count fails closed: nothing is allocated, an
// integrity error is recorded and alerted, and the registration
// waits for administrative investigation.