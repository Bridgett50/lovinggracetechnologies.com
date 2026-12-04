function issueMissingTickets(submissionId) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); }
  catch (err) { logError("issuance-recovery-lock", String(err), "attend", submissionId); return "LOCK FAILED"; }
  var toSend = null;
  var outcome = "";
  try {
    var ss = logBook();
    var sub = ss.getSheetByName("Submissions");
    if (!sub || sub.getLastRow() < 2) return "NOT FOUND";
    var lastCol = Math.max(sub.getLastColumn(), 5);
    var values = sub.getRange(1, 1, sub.getLastRow(), lastCol).getValues();
    var headers = values[0];
    var colOf = Object.create(null);
    headers.forEach(function (h, i) { if (h) colOf[h] = i; });
    var row = null;
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][colOf["Submission ID"]] || "") === String(submissionId)) { row = values[i]; break; }
    }
    if (!row) { outcome = "NOT FOUND"; return outcome; }
    // Per-event requested quantities (v3.9): a record carrying
    // either per-event field is new-style and both must be
    // present, integral and in range; anything else fails closed
    // (design correction 4). A record with neither is legacy and
    // its "tickets" value counts as March and Rally only.
    var storedQty_ = function (name) {
      if (colOf[name] === undefined) return null;
      var cell = row[colOf[name]];
      var raw = String(cell === null || cell === undefined ? "" : cell).trim();
      if (raw === "") return null;
      if (!/^\d+$/.test(raw)) return "BAD";
      return parseInt(raw, 10);
    };
    var reqV = storedQty_("tickets_vigil");
    var reqM = storedQty_("tickets_march");
    var vigilReq = 0, marchReq = 0;
    if (reqV !== null || reqM !== null) {
      if (reqV === null || reqM === null || reqV === "BAD" || reqM === "BAD" ||
          reqV < 0 || reqV > 6 || reqM < 0 || reqM > 6 || reqV + reqM < 1) {
        outcome = "NO VALID REQUESTED QUANTITY"; return outcome;
      }
      vigilReq = reqV; marchReq = reqM;
    } else {
      var legacyReq = storedQty_("tickets");
      if (legacyReq === null || legacyReq === "BAD" || legacyReq < 1 || legacyReq > 6) {
        outcome = "NO VALID REQUESTED QUANTITY"; return outcome;
      }
      marchReq = legacyReq;
    }
    var requested = vigilReq + marchReq;
    var visitorEmail = String(row[4] || "");
    var reg = { name: String(row[colOf["name"]] || ""), city: String(row[colOf["city"]] || ""),
      state: String(row[colOf["state"]] || ""), place: "" };
    reg.place = reg.city ? (reg.state ? reg.city + ", " + reg.state : reg.city) : reg.state;
    var sh = ticketListSheet();
    if (!verifyEventColumn_(sh, submissionId)) { outcome = "EVENT COLUMN GUARD FAILED"; return outcome; }
    var existing = readTicketListRows(sh);
    var mine = existing.filter(function (r) { return r.submissionId === String(submissionId); });
    // Per-event counts (v3.9): the reader normalizes a blank
    // Event to the March and Rally, so historical rows count
    // where they belong.
    var vigilHave = mine.filter(function (r) { return r.event === EVENT_VIGIL; }).length;
    var marchHave = mine.length - vigilHave;
    if (vigilHave > vigilReq || marchHave > marchReq) {
      logError("ISSUANCE_RECOVERY", "INTEGRITY: existing tickets (vigil " + vigilHave + " of " + vigilReq +
        ", march " + marchHave + " of " + marchReq + ") exceed the requested quantities; recovery stopped, nothing allocated",
        "attend", submissionId);
      try {
        MailApp.sendEmail(NOTIFY_TO, "TICKET ISSUANCE RECOVERY — INTEGRITY — God Knew Her Name March on Washington",
          "Recovery stopped for Submission ID: " + submissionId + "\nThe Ticket List already holds more tickets for this registration than were requested (Prayer Vigil: " + vigilHave + " held, " + vigilReq + " requested; March and Rally: " + marchHave + " held, " + marchReq + " requested). Nothing was allocated or issued. This registration needs administrative investigation.",
          { name: SENDER_NAME });
      } catch (err) { logError("issuance-integrity-alert", String(err), "attend", submissionId); }
      outcome = "OVERCOUNT — STOPPED";
      return outcome;
    }
    var vigilShort = vigilReq - vigilHave;
    var marchShort = marchReq - marchHave;
    var shortfall = vigilShort + marchShort;
    if (shortfall === 0) {
      logError("ISSUANCE_RECOVERY", "recovery run: registration already complete (" + requested + " tickets)", "attend", submissionId);
      outcome = "ALREADY COMPLETE";
      return outcome;
    }
    var listMax = 0;
    var usedKeys = Object.create(null);
    existing.forEach(function (r) {
      var n = parseTicketNumber(r.number);
      if (n !== null && n > listMax) listMax = n;
      if (r.key) usedKeys[r.key] = 1;
    });
    var props = PropertiesService.getScriptProperties();
    var stored = parseInt(props.getProperty("TICKET_SEQ_NEXT") || "", 10);
    if (!(stored > 0)) stored = 0;
    var floor = Math.max(stored, listMax + 1, sub.getLastRow() + 1);
    try {
      props.setProperty("TICKET_SEQ_NEXT", String(floor + shortfall));
    } catch (err) {
      logError("ticket-allocator-persist", String(err), "attend", submissionId);
      outcome = "ALLOCATOR PERSIST FAILED";
      return outcome;
    }
    var issued = [];
    var plan = [];
    for (var vj = 0; vj < vigilShort; vj++) plan.push(EVENT_VIGIL);
    for (var mj = 0; mj < marchShort; mj++) plan.push(EVENT_MARCH);
    for (var j = 0; j < shortfall; j++) {
      var t = { number: formatTicketNumber(floor + j), name: reg.name, place: reg.place,
        city: reg.city, state: reg.state, key: genClaimKey(usedKeys), event: plan[j] };
      if (appendTicketRowLocked_(sh, t, visitorEmail, submissionId)) issued.push(t);
    }
    logError("ISSUANCE_RECOVERY", "recovery issued " + issued.length + " of " + shortfall +
      " missing tickets (" + issued.map(function (x) { return x.number; }).join(",") + ")", "attend", submissionId);
    toSend = { email: visitorEmail, tickets: issued, wasZero: mine.length === 0, requested: requested };
    outcome = "ISSUED " + issued.length;
  } catch (err) {
    logError("issuance-recovery", String(err), "attend", submissionId);
    outcome = "ERROR";
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
  if (toSend && toSend.tickets.length > 0 && toSend.email) {
    try {
      var body = ATTEND_CONFIRMATION + "\n\nTicket numbers:\n" +
        toSend.tickets.map(function (x) { return x.number + " — " + (x.event || "March and Rally"); }).join("\n");
      if (!toSend.wasZero) {
        body += "\n\nThese tickets complete your earlier registration. You do not need to register again.";
      }
      var firstLine = ATTEND_CONFIRMATION.split("\n")[0].trim();
      var mailOptions = { name: SENDER_NAME };
      var enrich = buildTicketEmail(toSend.tickets);
      if (enrich.htmlBody) mailOptions.htmlBody = enrich.htmlBody;
      if (enrich.inlineImages) mailOptions.inlineImages = enrich.inlineImages;
      if (enrich.attachments) mailOptions.attachments = enrich.attachments;
      MailApp.sendEmail(toSend.email, firstLine, body, mailOptions);
    } catch (err) { logError("issuance-recovery-email", String(err), "attend", submissionId); }
  }
  return outcome;
}

// One-time backfill: every Attend registration already recorded
// RECEIVED in the Submissions sheet gets its Ticket List row, in
// sheet order, so the printed list also covers tickets issued
// before v3.7 (GKHN-000010 among them). The ticket number is the
// Submissions row number, exactly as at issue time. Guarded by
// the TICKET_LIST_BACKFILL_V1 script property; numbers already
// on the list are skipped, so a re-run changes nothing. One lock
// acquisition by the caller; row writes go through the locked
// helper (gate 4, correction 1).
function backfillTicketList(force) {
  var props = PropertiesService.getScriptProperties();
  if (!force && props.getProperty("TICKET_LIST_BACKFILL_V1")) return;
  var lock = LockService.getScriptLock();
  var held = false;
  try { lock.waitLock(30000); held = true; } catch (err) { logError("ticket-list-backfill-lock", String(err), "attend", ""); }
  if (!held) return;
  try {
    if (!force && props.getProperty("TICKET_LIST_BACKFILL_V1")) return;
    var ss = logBook();
    var sub = ss.getSheetByName("Submissions");
    if (!sub || sub.getLastRow() < 2) {
      props.setProperty("TICKET_LIST_BACKFILL_V1", "done");
      return;
    }
    var lastCol = Math.max(sub.getLastColumn(), 5);
    var values = sub.getRange(1, 1, sub.getLastRow(), lastCol).getValues();
    var headers = values[0];
    var colOf = Object.create(null);
    headers.forEach(function (h, i) { if (h) colOf[h] = i; });
    var list = ticketListSheet();
    var have = Object.create(null);
    readTicketListRows(list).forEach(function (r) { if (r.number) have[r.number] = 1; });
    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      if (colOf["Form"] === undefined || row[colOf["Form"]] !== FORMS.attend.subject) continue;
      if (colOf["Status"] === undefined || row[colOf["Status"]] !== "RECEIVED") continue;
      var number = ticketNumberForRow(i + 1);
      if (have[number]) continue;
      have[number] = 1;
      var reg = { name: String(colOf["name"] !== undefined ? (row[colOf["name"]] || "") : ""),
        city: String(colOf["city"] !== undefined ? (row[colOf["city"]] || "") : ""),
        state: String(colOf["state"] !== undefined ? (row[colOf["state"]] || "") : "") };
      // Historical rows keep their original Registered timestamp,
      // so this append writes the row directly instead of through
      // the helper (which stamps new Date()).
      list.appendRow([number, sanitize(reg.name), sanitize(reg.city), sanitize(reg.state),
        sanitize(colOf["Visitor email"] !== undefined ? (row[colOf["Visitor email"]] || "") : ""),
        colOf["Timestamp"] !== undefined ? (row[colOf["Timestamp"]] || "") : "", "☐", "", ""]);
    }
    props.setProperty("TICKET_LIST_BACKFILL_V1", "done");
  } catch (err) {
    logError("ticket-list-backfill", String(err), "attend", "");
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

// Manual entry for the Apps Script editor: reconcile the Ticket
// List against the Submissions sheet now. Numbers already on the
// list are skipped, so this only adds rows that are missing; it
// never renumbers or duplicates a ticket (ChatGPT v3.7 check,
// finding 6).
function runTicketListBackfill() {
  backfillTicketList(true);
}

// Claim-key backfill (gate 7): every Ticket List row with an
// empty Claim key gets one, and historical rows get their
// Submission ID from the Submissions sheet, matched by the
// historical row number (pre-v3.8 tickets only — v3.8 tickets
// carry their real Submission ID from issuance). The whole pass
// runs under the script lock; each key cell is re-read
// immediately before writing and written only if still empty;
// keys are checked against every existing key and every key
// generated in this same pass. Guarded by TICKET_CLAIM_KEYS_V1,
// set only when a full pass finishes, so the backfill is safe to
// rerun and a partial run is completed by rerunning.
function backfillClaimKeys(force) {
  var props = PropertiesService.getScriptProperties();
  if (!force && props.getProperty("TICKET_CLAIM_KEYS_V1")) return "DONE ALREADY";
  var lock = LockService.getScriptLock();
  var held = false;
  try { lock.waitLock(30000); held = true; } catch (err) { logError("claim-key-backfill-lock", String(err), "attend", ""); }
  if (!held) return "LOCK FAILED";
  try {
    var sh = ticketListSheet();
    var rows = readTicketListRows(sh);
    var usedKeys = Object.create(null);
    rows.forEach(function (r) { if (r.key) usedKeys[r.key] = 1; });
    var ss = logBook();
    var sub = ss.getSheetByName("Submissions");
    var subIds = Object.create(null);
    if (sub && sub.getLastRow() >= 2) {
      var lastCol = Math.max(sub.getLastColumn(), 5);
      var values = sub.getRange(1, 1, sub.getLastRow(), lastCol).getValues();
      var headers = values[0];
      var idCol = -1;
      headers.forEach(function (h, i) { if (h === "Submission ID") idCol = i; });
      if (idCol >= 0) {
        for (var i = 1; i < values.length; i++) subIds[i + 1] = String(values[i][idCol] || "");
      }
    }
    rows.forEach(function (r) {
      if (!r.submissionId) {
        var n = parseTicketNumber(r.number);
        if (n !== null && subIds[n]) sh.getRange(r.rowIndex, 8).setValue(subIds[n]);
      }
      var cell = sh.getRange(r.rowIndex, 9);
      if (!String(cell.getValue() || "")) {
        cell.setValue(genClaimKey(usedKeys));
      }
    });
    props.setProperty("TICKET_CLAIM_KEYS_V1", "done");
    return "DONE";
  } catch (err) {
    logError("claim-key-backfill", String(err), "attend", "");
    return "ERROR";
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

// Manual entry for the Apps Script editor: run the claim-key
// backfill now (rows already keyed are skipped).
function runClaimKeyBackfill() {
  return backfillClaimKeys(true);
}

// Compromise recovery (gate 2): replaces one ticket's claim key
// under the lock; the old QR stops working at once. Logs to the
// Errors sheet.
function rotateClaimKey(number) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); }
  catch (err) { logError("claim-key-rotate-lock", String(err), "attend", ""); return "LOCK FAILED"; }
  try {
    var sh = ticketListSheet();
    var rows = readTicketListRows(sh);
    var usedKeys = Object.create(null);
    rows.forEach(function (r) { if (r.key) usedKeys[r.key] = 1; });
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].number === String(number)) {
        var fresh = genClaimKey(usedKeys);
        sh.getRange(rows[i].rowIndex, 9).setValue(fresh);
        logError("claim-key-rotate", "claim key rotated for " + number, "attend", rows[i].submissionId);
        return "ROTATED";
      }
    }
    return "NOT FOUND";
  } catch (err) {
    logError("claim-key-rotate", String(err), "attend", "");
    return "ERROR";
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

// Re-issues one ticket by email (gate 2): the designed ticket
// with its current key and QR, sent to the email on its Ticket
// List row. Logs to the Errors sheet.
function resendTicket(number) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(30000); }
  catch (err) { logError("ticket-resend-lock", String(err), "attend", ""); return "LOCK FAILED"; }
  var found = null;
  try {
    var sh = ticketListSheet();
    var rows = readTicketListRows(sh);
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].number === String(number)) { found = rows[i]; break; }
    }
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
  if (!found) return "NOT FOUND";
  var ticket = { number: found.number, name: String(found.name || ""), city: String(found.city || ""),
    state: String(found.state || ""), key: found.key, event: found.event,
    place: found.city ? (found.state ? found.city + ", " + found.state : String(found.city)) : String(found.state || "") };
  try {
    var body = ATTEND_CONFIRMATION + "\n\nTicket numbers:\n" + ticket.number + " — " + (ticket.event || "March and Rally");
    var mailOptions = { name: SENDER_NAME };
    var enrich = buildTicketEmail([ticket]);
    if (enrich.htmlBody) mailOptions.htmlBody = enrich.htmlBody;
    if (enrich.inlineImages) mailOptions.inlineImages = enrich.inlineImages;
    if (enrich.attachments) mailOptions.attachments = enrich.attachments;
    MailApp.sendEmail(String(found.email), ATTEND_CONFIRMATION.split("\n")[0].trim(), body, mailOptions);
    logError("ticket-resend", "ticket " + number + " resent to its Ticket List email", "attend", found.submissionId);
    return "RESENT";
  } catch (err) {
    logError("ticket-resend", String(err), "attend", found.submissionId);
    return "ERROR";
  }
}

// Manual entry for the Apps Script editor: run this ONCE after
// pasting v3.7 and before deploying, so the march account grants
// the two new permissions v3.7 needs (external requests for the
// ticket QR image, and Drive for the ticket PDF) in a single
// consent (ChatGPT v3.7 check, finding D). It fetches one QR
// image and creates then trashes one small Drive file; it sends
// no email and records nothing.
function authorizeNewServices() {
  var resp = UrlFetchApp.fetch("https://api.qrserver.com/v1/create-qr-code/?size=60x60&margin=0&data=GKHN-000000");
  var tmp = DriveApp.createFile(Utilities.newBlob("<p>authorization test</p>", "text/html", "gkhn-auth-test.html"));
  var pdf = tmp.getAs("application/pdf");
  DriveApp.getFileById(tmp.getId()).setTrashed(true);
  return "OK: QR fetch " + resp.getResponseCode() + ", PDF bytes " + pdf.getBytes().length;
}

// ---- the Attend ticket pages (v3.8) ----
// Shown only when the registration was recorded. Styled after the
// Toni Green Diamond Jubilee ticket the owner supplied as the
// design standard (Nov 30, 2026): platinum-silver frame, burgundy
// ribbon, framed details panel, Toni's full artwork unaltered
// (object-fit: contain, no crop), registrant name sized by length.
// v3.8 (owner direction and the approved design, Nov 30, 2026):
// one ticket block per issued ticket, each with its own number
// and a QR encoding that ticket's claim link; the details panel
// carries the rally time and the proposed location (gate 5); a
// Print / Save as PDF button prints the ticket blocks only
// (gate 6); links are masked words, never printed addresses
// (gate 6); a partial issuance says so plainly (gate 4).
function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Registrant-name sizing (v3.7): long names step down instead of
// overflowing the ticket. The class helper serves the ticket
// page; the pixel twin serves the email and print HTML, where
// each value must ride inline.
function ticketNameClass(name) {
  var n = String(name || "").length;
  if (n <= 22) return "name-lg";
  if (n <= 36) return "name-md";
  return "name-sm";
}
function ticketNamePx(name) {
  var c = ticketNameClass(name);
  return c === "name-lg" ? 19 : (c === "name-md" ? 16 : 13);
}

// The gate 5 details panel, identical on the ticket page, the
// claim page, the email HTML and the PDF.
// The two ticketed events (v3.9). The stored Event value on a
// Ticket List row is the label itself; a blank Event (every row
// written before v3.9) reads as the March and Rally.
var EVENT_VIGIL = "Prayer Vigil";
var EVENT_MARCH = "March and Rally";
var TICKET_EVENT_HEADER = "Event";

// The per-event requested-counts sentence for the confirmation
// email (design correction 6): names only the events the
// registrant selected, with correct singular and plural.
function requestedSentence(v, m) {
  var parts = [];
  if (v > 0) parts.push(v + (v === 1 ? " Prayer Vigil ticket" : " Prayer Vigil tickets"));
  if (m > 0) parts.push(m + (m === 1 ? " March and Rally ticket" : " March and Rally tickets"));
  return "You requested " + parts.join(" and ") + ".";
}

function ticketPanelLines(eventLabel) {
  if (eventLabel === EVENT_VIGIL) {
    return { d1: "PRAYER VIGIL", d2: "Friday, October 22, 2027",
      d3: "5:00 PM - 9:00 PM ET", d4: "October 21-24, 2027 · Washington, DC",
      loc: "Proposed location: The National Mall, Washington, DC." };
  }
  return { d1: "MARCH AND RALLY", d2: "Saturday, October 23, 2027",
    d3: "10:00 AM - 3:00 PM ET", d4: "October 21-24, 2027 · Washington, DC",
    loc: "Proposed location: The National Mall, Washington, DC." };
}

function claimQrSvg(ticket) {
  try {
    var qr = qrcode(0, "M");
    qr.addData(claimUrlFor(ticket));
    qr.make();
    return qr.createSvgTag({ cellSize: 5, margin: 10, scalable: true });
  } catch (err) {
    logError("ticket-page-qr", String(err), "attend", "");
    return "";
  }
}

// The email and PDF QR image, generated locally (v3.8.1,
// ChatGPT code-check finding 3): the claim URL is a bearer
// credential, so it is never sent to a third-party QR service.
// The PNG is rendered from the inlined qrcode library's module
// matrix by the small encoder below (grayscale, stored-block
// zlib — a valid PNG with no compression library needed).
var PNG_CRC_TABLE = null;
function pngCrc32(bytes) {
  if (!PNG_CRC_TABLE) {
    PNG_CRC_TABLE = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      PNG_CRC_TABLE[n] = c >>> 0;
    }
  }
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < bytes.length; i++) crc = PNG_CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function pngChunk(type, data) {
  var out = [];
  var len = data.length;
  out.push((len >>> 24) & 0xFF, (len >>> 16) & 0xFF, (len >>> 8) & 0xFF, len & 0xFF);
  var typeBytes = [];
  for (var i = 0; i < 4; i++) typeBytes.push(type.charCodeAt(i));
  var body = typeBytes.concat(data);
  for (var j = 0; j < body.length; j++) out.push(body[j]);
  var crc = pngCrc32(body);
  out.push((crc >>> 24) & 0xFF, (crc >>> 16) & 0xFF, (crc >>> 8) & 0xFF, crc & 0xFF);
  return out;
}
function pngZlibStored(data) {
  var out = [0x78, 0x01];
  var pos = 0;
  while (pos < data.length) {
    var blockLen = Math.min(65535, data.length - pos);
    var last = (pos + blockLen >= data.length) ? 1 : 0;
    out.push(last, blockLen & 0xFF, (blockLen >>> 8) & 0xFF,
      (~blockLen) & 0xFF, ((~blockLen) >>> 8) & 0xFF);
    for (var i = 0; i < blockLen; i++) out.push(data[pos + i]);
    pos += blockLen;
  }
  var a = 1, b = 0;
  for (var j = 0; j < data.length; j++) {
    a = (a + data[j]) % 65521;
    b = (b + a) % 65521;
  }
  var adler = ((b << 16) | a) >>> 0;
  out.push((adler >>> 24) & 0xFF, (adler >>> 16) & 0xFF, (adler >>> 8) & 0xFF, adler & 0xFF);
  return out;
}