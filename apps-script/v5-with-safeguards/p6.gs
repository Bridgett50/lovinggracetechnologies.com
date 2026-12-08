function qrPngBlob(ticket) {
  var qr = qrcode(0, "M");
  qr.addData(claimUrlFor(ticket));
  qr.make();
  var count = qr.getModuleCount();
  var cell = 3, margin = 4;
  var size = (count + margin * 2) * cell;
  var raw = [];
  for (var y = 0; y < size; y++) {
    raw.push(0);
    var my = Math.floor(y / cell) - margin;
    for (var x = 0; x < size; x++) {
      var mx = Math.floor(x / cell) - margin;
      var dark = (my >= 0 && my < count && mx >= 0 && mx < count) ? qr.isDark(my, mx) : false;
      raw.push(dark ? 0 : 255);
    }
  }
  var ihdr = [(size >>> 24) & 0xFF, (size >>> 16) & 0xFF, (size >>> 8) & 0xFF, size & 0xFF,
    (size >>> 24) & 0xFF, (size >>> 16) & 0xFF, (size >>> 8) & 0xFF, size & 0xFF,
    8, 0, 0, 0, 0];
  var png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
    .concat(pngChunk("IHDR", ihdr))
    .concat(pngChunk("IDAT", pngZlibStored(raw)))
    .concat(pngChunk("IEND", []));
  var bytes = Utilities.newBlob(png, "image/png").getBytes();
  var blob = Utilities.newBlob(bytes, "image/png", ticket.number + ".png");
  return blob;
}

var TICKET_PAGE_CSS =
  "body{font-family:Georgia,'Times New Roman',serif;margin:0;padding:2.2em .8em;text-align:center;color:#33302E;" +
  "background:#EDEDF0;background-image:radial-gradient(circle,#FFFFFF 1px,transparent 1.4px),radial-gradient(circle,#C9C9D2 1px,transparent 1.4px);background-size:26px 26px,42px 42px;background-position:0 0,13px 21px}" +
  ".ticket{display:flex;max-width:46em;margin:0 auto 1.4em;background:#FFFFFF;text-align:left;" +
  "border:2px solid #A7A7B3;outline:1px solid #D8D8E0;outline-offset:5px;box-shadow:0 10px 34px rgba(40,30,40,.18)}" +
  ".art{flex:0 0 27%;background:#F6F1E7;border-right:1px solid #D8D8E0;display:flex;align-items:stretch;overflow:hidden}" +
  ".art img{width:100%;height:100%;object-fit:contain;display:block}" +
  ".main{flex:1;padding:1.3em 1.4em 1.2em}" +
  ".crest{color:#8E8E9C;font-size:.95em;letter-spacing:.5em;margin:0}" +
  "h1{color:#7A1220;font-size:1.72em;letter-spacing:.06em;margin:.18em 0 .05em;font-weight:700}" +
  ".sub{letter-spacing:.34em;font-size:.8em;color:#4A4642;margin:.1em 0 .7em}" +
  ".ribbon{background:#7A1220;color:#FFFFFF;letter-spacing:.22em;font-size:.82em;padding:.42em .6em;text-align:center;margin:.4em 0 .8em}" +
  ".panel{border:1px solid #C9BBA3;background:#FBF7EF;padding:.7em .9em;text-align:center}" +
  ".panel .d1{letter-spacing:.14em;font-size:.78em;color:#655D55;margin:0}" +
  ".panel .d2{font-size:1.12em;margin:.15em 0 0;color:#33302E}" +
  ".panel .d3{font-size:.95em;margin:.1em 0 0;color:#33302E}" +
  ".locline{font-size:.9em;color:#4A4642;text-align:center;margin:.55em 0 0}" +
  ".reg{margin:.85em 0 0;text-align:center}" +
  ".reg .label{letter-spacing:.24em;font-size:.68em;color:#8E8E9C;margin:0}" +
  ".reg .name{font-style:italic;margin:.12em 0 0;color:#7A1220}" +
  ".reg .name-lg{font-size:1.18em}" +
  ".reg .name-md{font-size:.98em}" +
  ".reg .name-sm{font-size:.82em;line-height:1.3;overflow-wrap:anywhere}" +
  ".reg .place{font-size:.95em;margin:.05em 0 0}" +
  ".scan{margin:1em 0 0;text-align:center}" +
  ".scan .qr{width:8.5em;margin:0 auto}" +
  ".scan .qr svg{width:100%;height:auto;display:block}" +
  ".scan .tlabel{letter-spacing:.22em;font-size:.62em;color:#8E8E9C;margin:.7em 0 .15em}" +
  ".scan .tnum{font-size:1.05em;letter-spacing:.06em;margin:0;color:#33302E;font-weight:700}" +
  "p.note{max-width:36em;margin:1.1em auto 0;font-size:.95em;text-align:center}" +
  ".printrow{max-width:46em;margin:0 auto 1.2em;text-align:center}" +
  ".printbtn{font-family:Georgia,serif;font-size:1em;background:#7A1220;color:#FFFFFF;border:none;padding:.6em 1.4em;cursor:pointer;letter-spacing:.08em}" +
  ".record{max-width:36em;margin:0 auto;background:#FFFFFF;border:1px solid #C9BBA3;padding:1em 1.2em;text-align:left}" +
  ".record h2{color:#7A1220;font-size:1.15em;margin:.1em 0 .6em;text-align:center}" +
  ".record p{margin:.35em 0;font-size:1em}" +
  ".record .k{color:#8E8E9C;letter-spacing:.14em;font-size:.72em}" +
  "a{color:#7A1220}" +
  "@media (max-width:560px){.ticket{flex-direction:column}.art{flex:none;height:11em;border-right:none;border-bottom:1px solid #D8D8E0}}" +
  "@media print{body{background:#FFFFFF;padding:0}.noprint{display:none}.ticket{box-shadow:none;page-break-inside:avoid}}";

function ticketBlockHtml(ticket) {
  var art = SITE_BASE + "assets/phoenix-tree.png";
  var p = ticketPanelLines(ticket.event);
  var qrSvg = claimQrSvg(ticket);
  return "<div class=\"ticket\">" +
    "<div class=\"art\"><img src=\"" + art + "\" alt=\"The Phoenix Tree, artwork for the march\"></div>" +
    "<div class=\"main\">" +
    "<p class=\"crest\">◆ ◆ ◆</p>" +
    "<h1>GOD KNEW HER NAME</h1>" +
    "<p class=\"sub\">MARCH ON WASHINGTON</p>" +
    "<div class=\"ribbon\">FREE TICKET</div>" +
    "<div class=\"panel\">" +
    "<p class=\"d1\">" + p.d1 + "</p>" +
    "<p class=\"d2\">" + p.d2 + "</p>" +
    "<p class=\"d3\">" + p.d3 + "</p>" +
    "<p class=\"d3\">" + p.d4 + "</p>" +
    "</div>" +
    "<p class=\"locline\">" + p.loc + "</p>" +
    "<div class=\"reg\">" +
    "<p class=\"label\">REGISTERED TO</p>" +
    "<p class=\"name " + ticketNameClass(ticket.name) + "\">" + esc(ticket.name) + "</p>" +
    (ticket.place ? "<p class=\"place\">" + esc(ticket.place) + "</p>" : "") +
    "</div>" +
    "<div class=\"scan\">" +
    (qrSvg ? "<div class=\"qr\">" + qrSvg + "</div>" : "") +
    "<p class=\"tlabel\">TICKET NUMBER</p>" +
    "<p class=\"tnum\">" + esc(ticket.number) + "</p>" +
    "</div>" +
    "</div>" +
    "</div>";
}

// Enabled only in the isolated rehearsal deployment.
function ticketDownloadPilotEnabled_() {
  return PropertiesService.getScriptProperties().getProperty("GKHN_TICKET_DOWNLOAD_PILOT") === "true";
}

// Pass only the ticket number, event and QR bitmap to the app. The URL
// fragment is consumed by the browser and never sent to the web server.
function ticketAppHref_(tickets) {
  try {
    var cards = tickets.map(function (ticket) {
      if (!ticket.key || !/^GKHN-\d+$/.test(ticket.number)) throw new Error("Ticket credential is unavailable");
      var qr = qrcode(0, "M");
      qr.addData(claimUrlFor(ticket));
      qr.make();
      var size = qr.getModuleCount(), bytes = [], value = 0, bit = 0;
      for (var y = 0; y < size; y++) {
        for (var x = 0; x < size; x++) {
          value = (value << 1) | (qr.isDark(y, x) ? 1 : 0);
          if (++bit === 8) { bytes.push(value > 127 ? value - 256 : value); value = 0; bit = 0; }
        }
      }
      if (bit) { value <<= 8 - bit; bytes.push(value > 127 ? value - 256 : value); }
      return [ticket.number, ticket.event === EVENT_VIGIL ? "vigil" : "march", size, Utilities.base64Encode(bytes)];
    });
    return SITE_BASE + "my-tickets/#save=" + encodeURIComponent(JSON.stringify(cards));
  } catch (err) {
    logError("ticket-app-handoff", "Ticket app transfer unavailable", "attend", "");
    return "";
  }
}

function ticketPilotHeading_(tickets) {
  var appHref = ticketAppHref_(tickets);
  return '<div class="printrow noprint"><h1>Your free ticket is ready</h1>' +
    '<p>Save your ticket now so you can show it without internet access. Keep your copy private.</p>' +
    (appHref ? '<a class="printbtn" href="' + esc(appHref) + '" target="_top" rel="noreferrer">Save in My Tickets</a> ' : '') +
    '<button class="printbtn" id="save-ticket" type="button" hidden>Download offline ticket</button> ' +
    '<button class="printbtn" type="button" onclick="window.print()">Print / Save as PDF</button></div>';
}

function ticketPilotScript_() {
  var offlineHead = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">" +
    '<title>God Knew Her Name March Tickets</title><style>';
  return '<script>(function () {' +
    'var button = document.getElementById("save-ticket");' +
    'if (!button || !window.Blob || !window.URL || !URL.createObjectURL) return;' +
    'button.hidden = false;' +
    'button.addEventListener("click", function () {' +
    'var contents = "";' +
    'document.querySelectorAll(".ticket").forEach(function (ticket) {' +
    'var copy = ticket.cloneNode(true);' +
    'copy.querySelectorAll(".art").forEach(function (art) { art.remove(); });' +
    'contents += copy.outerHTML;' +
    '});' +
    'var css = document.querySelector("style").textContent;' +
    'var file = new Blob([' + JSON.stringify(offlineHead) + ', css,' +
    '"</style></head><body>", contents, "</body></html>"], { type: "text/html;charset=utf-8" });' +
    'var url = URL.createObjectURL(file);' +
    'var link = document.createElement("a");' +
    'link.href = url; link.download = "GKHN-Offline-Tickets.html";' +
    'document.body.appendChild(link); link.click(); link.remove();' +
    'setTimeout(function () { URL.revokeObjectURL(url); }, 30000);' +
    '});})();</script>';
}

function ticketPage(next, tickets, noteState) {
  var pilot = ticketDownloadPilotEnabled_();
  var safe = String(next).replace(/"/g, "%22");
  var blocks = "";
  for (var i = 0; i < tickets.length; i++) blocks += ticketBlockHtml(tickets[i]);
  var partial = "";
  if (tickets.requested && tickets.length < tickets.requested) {
    partial = "<p class=\"note noprint\">You requested " + tickets.requested + " tickets. " + tickets.length +
      " were issued above. " + (pilot ? "Save the issued tickets and contact the organizing team about any missing tickets. " : "The organizing team has been notified and will send the remaining ticket(s). ") +
      "You do not need to register again.</p>";
  }
  var html =
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
    "<title>Your Free Ticket — God Knew Her Name March on Washington</title>" +
    "<style>" + TICKET_PAGE_CSS + "</style></head><body>" +
    (pilot ? ticketPilotHeading_(tickets) : "<div class=\"printrow noprint\"><button class=\"printbtn\" onclick=\"window.print()\">Print / Save as PDF</button></div>") +
    blocks +
    partial +
    (pilot ? "<p class=\"note noprint\">" + (noteState === "sent"
      ? "A backup copy was sent by email."
      : "Your ticket is ready to use. The backup email has not been confirmed.") + "</p>" :
    "<p class=\"note noprint\">Keep this ticket. " + (noteState === "queued"
      ? "Your confirmation email has not been sent yet. A note has been left for the organizing team to send it. Please keep an eye on your inbox and spam folder, and contact the organizing team through the Contact page if it does not arrive."
      : noteState === "none"
      ? "Your confirmation email has not been sent yet, and a note could not be left for the organizing team automatically. Please contact the organizing team through the Contact page so they can send it."
      : "A copy has been sent to your email address.") +
    " Your registration confirmation is your free ticket.</p>") +
    "<p class=\"note noprint\">God Knew Her Name March on Washington takes its name from 'God Knew Her Name,' the song by Toni Green. It is a testimony for people who prayed, served, and carried pain quietly and were still seen by God. This gathering carries that testimony to Washington.</p>" +
    "<p class=\"note noprint\"><a href=\"" + SITE_BASE + "\" target=\"_top\" rel=\"noreferrer\">God Knew Her Name March on Washington</a> · <a href=\"" + SITE_BASE + "special-events/\" target=\"_top\" rel=\"noreferrer\">Special Events page</a></p>" +
    "<p class=\"note noprint\"><a href=\"" + safe + "\" target=\"_top\">Continue to the march site</a></p>" +
    (pilot ? ticketPilotScript_() : "") + "</body></html>";
  return HtmlService.createHtmlOutput(html);
}

// ---- the claim page (v3.8, gate 3) ----
// The page a ticket's QR opens: the registration record for that
// one ticket. The claim key is a bearer credential, so the page
// shows the record, never the viewer's identity, and the email
// is masked (owner decision, Nov 30, 2026).
function maskEmail(email) {
  var s = String(email || "");
  var at = s.indexOf("@");
  if (at < 1) return "***";
  return s.charAt(0) + "***" + s.substring(at);
}

function formatRegistered(v) {
  if (Object.prototype.toString.call(v) === "[object Date]" && !isNaN(v.getTime())) {
    return Utilities.formatDate(v, "America/Chicago", "MMMM d, yyyy, h:mm a") + " CT";
  }
  return String(v || "");
}

function checkInDisplay(v) {
  var s = String(v || "").trim();
  if (s === "" || s === "☐") return "Not checked in";
  return s;
}

function claimPage(row) {
  var pilot = ticketDownloadPilotEnabled_();
  var place = row.city ? (row.state ? row.city + ", " + row.state : String(row.city)) : String(row.state || "");
  var ticket = { number: row.number, name: String(row.name || ""), place: place,
    city: String(row.city || ""), state: String(row.state || ""), key: row.key, event: row.event };
  var html =
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
    "<title>Registration Record — God Knew Her Name March on Washington</title>" +
    "<style>" + TICKET_PAGE_CSS + "</style></head><body>" +
    (pilot ? ticketPilotHeading_([ticket]) : "<div class=\"printrow noprint\"><button class=\"printbtn\" onclick=\"window.print()\">Print / Save as PDF</button></div>") +
    ticketBlockHtml(ticket) +
    "<div class=\"record noprint\">" +
    "<h2>Registration record</h2>" +
    "<p><span class=\"k\">TICKET NUMBER</span><br>" + esc(row.number) + "</p>" +
    "<p><span class=\"k\">REGISTERED TO</span><br>" + esc(row.name) + "</p>" +
    "<p><span class=\"k\">EMAIL</span><br>" + esc(maskEmail(row.email)) + "</p>" +
    (place ? "<p><span class=\"k\">CITY, STATE</span><br>" + esc(place) + "</p>" : "") +
    "<p><span class=\"k\">REGISTERED</span><br>" + esc(formatRegistered(row.registered)) + "</p>" +
    "<p><span class=\"k\">CHECK-IN STATUS</span><br>" + esc(checkInDisplay(row.checkedIn)) + "</p>" +
    "</div>" +
    "<p class=\"note noprint\">This page shows the record for this ticket. It does not identify the person viewing it.</p>" +
    "<p class=\"note noprint\">This page opens from the code printed on the ticket. Keep your ticket like a ticket.</p>" +
    "<p class=\"note noprint\"><a href=\"" + SITE_BASE + "\" target=\"_top\" rel=\"noreferrer\">God Knew Her Name March on Washington</a> · <a href=\"" + SITE_BASE + "special-events/\" target=\"_top\" rel=\"noreferrer\">Special Events page</a></p>" +
    (pilot ? ticketPilotScript_() : "") + "</body></html>";
  return HtmlService.createHtmlOutput(html);
}

// One generic page for every claim failure (gate 2): no detail
// distinguishes an unknown number, a wrong key, an empty stored
// key, or a duplicate number.
function ticketNotFoundPage() {
  var html =
    "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
    "<title>Ticket Not Found — God Knew Her Name March on Washington</title>" +
    "<style>body{font-family:Georgia,serif;background:#FAF7F2;color:#30292E;text-align:center;padding:3em 1em} p{max-width:34em;margin:0 auto 1em} a{color:#7A1220}</style></head><body>" +
    "<p>That ticket could not be found.</p>" +
    "<p>Check the code on the ticket and try again, or reach the organizing team through the march site.</p>" +
    "<p><a href=\"" + SITE_BASE + "\" target=\"_top\" rel=\"noreferrer\">God Knew Her Name March on Washington</a></p>" +
    "</body></html>";
  return HtmlService.createHtmlOutput(html);
}

// ---- the emailed tickets (v3.8) ----
// Builds the designed-ticket enrichments for the Attend
// confirmation email: an HTML body carrying every issued ticket
// (one claim QR image per ticket) and a printable PDF with one
// ticket per page. The QR PNGs are generated locally by
// qrPngBlob and encode each ticket's claim link; the claim URL
// never leaves the endpoint (v3.8.1). Every piece is attempted
// separately: a failure is logged and that piece is simply left
// out, so the confirmation email always sends with the approved
// plain-text body (gate 8).
function buildTicketEmail(tickets) {
  var out = { htmlBody: null, inlineImages: null, attachments: null };
  var pngs = [];
  var images = {};
  var anyImage = false;
  for (var i = 0; i < tickets.length; i++) {
    var png = null;
    try {
      png = qrPngBlob(tickets[i]);
      images["ticketqr" + i] = png;
      anyImage = true;
    } catch (err) {
      logError("ticket-qr-render", String(err), "attend", "");
      png = null;
    }
    pngs.push(png);
  }
  try {
    var h = "";
    for (var j = 0; j < tickets.length; j++) h += ticketEmailHtml(tickets[j], pngs[j] ? "ticketqr" + j : null);
    out.htmlBody = h;
    if (anyImage) out.inlineImages = images;
  } catch (err) {
    logError("ticket-email-html", String(err), "attend", "");
    out.htmlBody = null;
    out.inlineImages = null;
  }
  try {
    var printHtml = ticketPrintHtml(tickets, pngs);
    var tmp = DriveApp.createFile(Utilities.newBlob(printHtml, "text/html", "tickets.html"));
    var pdf = tmp.getAs("application/pdf");
    pdf.setName(tickets.length === 1
      ? "God-Knew-Her-Name-Ticket-" + tickets[0].number + ".pdf"
      : "God-Knew-Her-Name-Tickets.pdf");
    try { DriveApp.getFileById(tmp.getId()).setTrashed(true); } catch (trashErr) {}
    out.attachments = [pdf];
  } catch (err) {
    logError("ticket-pdf", String(err), "attend", "");
    out.attachments = null;
  }
  return out;
}

// One ticket's HTML body: email-safe table layout, inline styles
// only, in the Diamond Jubilee language of the ticket page. The
// info links are masked words (gate 6); the plain-text body keeps
// its two URL lines, as approved.
function ticketEmailHtml(ticket, qrCid) {
  var art = SITE_BASE + "assets/phoenix-tree.png";
  var p = ticketPanelLines(ticket.event);
  var h = "";
  h += "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#EDEDF0;padding:24px 0;\"><tr><td align=\"center\">";
  h += "<table role=\"presentation\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" style=\"background:#FFFFFF;border:2px solid #A7A7B3;font-family:Georgia,'Times New Roman',serif;color:#33302E;\">";
  h += "<tr><td align=\"center\" style=\"padding:20px 20px 4px;\"><img src=\"" + art + "\" width=\"150\" alt=\"The Phoenix Tree, artwork for the march\" style=\"display:block;\"></td></tr>";
  h += "<tr><td align=\"center\" style=\"padding:6px 20px 0;\">" +
    "<div style=\"color:#8E8E9C;font-size:13px;letter-spacing:6px;\">&#9670; &#9670; &#9670;</div>" +
    "<div style=\"color:#7A1220;font-size:26px;font-weight:bold;letter-spacing:2px;padding-top:4px;\">GOD KNEW HER NAME</div>" +
    "<div style=\"color:#4A4642;font-size:12px;letter-spacing:5px;padding-top:2px;\">MARCH ON WASHINGTON</div></td></tr>";
  h += "<tr><td style=\"padding:14px 20px 0;\"><div style=\"background:#7A1220;color:#FFFFFF;text-align:center;letter-spacing:4px;font-size:13px;padding:8px 6px;\">FREE TICKET</div></td></tr>";
  h += "<tr><td style=\"padding:12px 20px 0;\"><div style=\"border:1px solid #C9BBA3;background:#FBF7EF;text-align:center;padding:10px 8px;\">" +
    "<div style=\"color:#655D55;font-size:11px;letter-spacing:2px;\">" + p.d1 + "</div>" +
    "<div style=\"font-size:17px;padding-top:3px;\">" + p.d2 + "</div>" +
    "<div style=\"font-size:14px;padding-top:2px;\">" + p.d3 + "</div>" +
    "<div style=\"font-size:14px;padding-top:2px;\">" + p.d4 + "</div></div>" +
    "<div style=\"font-size:13px;color:#4A4642;padding-top:6px;\">" + p.loc + "</div></td></tr>";
  h += "<tr><td align=\"center\" style=\"padding:14px 20px 0;\">" +
    "<div style=\"color:#8E8E9C;font-size:10px;letter-spacing:4px;\">REGISTERED TO</div>" +
    "<div style=\"color:#7A1220;font-style:italic;font-size:" + ticketNamePx(ticket.name) + "px;padding-top:3px;\">" + esc(ticket.name) + "</div>" +
    (ticket.place ? "<div style=\"font-size:14px;padding-top:2px;\">" + esc(ticket.place) + "</div>" : "") +
    "</td></tr>";
  h += "<tr><td align=\"center\" style=\"padding:16px 20px 0;\">" +
    (qrCid ? "<img src=\"cid:" + qrCid + "\" width=\"180\" height=\"180\" alt=\"QR code for ticket " + esc(ticket.number) + "\" style=\"display:block;\">" : "") +
    "<div style=\"color:#8E8E9C;font-size:10px;letter-spacing:4px;padding-top:8px;\">TICKET NUMBER</div>" +
    "<div style=\"font-size:18px;font-weight:bold;letter-spacing:1px;padding-top:2px;\">" + esc(ticket.number) + "</div></td></tr>";
  h += "<tr><td style=\"padding:18px 28px 6px;font-size:14px;line-height:1.55;\">" +
    "<p style=\"margin:0 0 10px;\">October 21–24, 2027<br>Washington, DC<br>Prayer Vigil: Friday, October 22, 2027<br>March and Rally: Saturday, October 23, 2027</p>" +
    "<p style=\"margin:0 0 10px;\">Keep this confirmation as your free ticket.</p>" +
    "<p style=\"margin:0 0 10px;\">Event locations, access arrangements and programming remain subject to applicable approvals and coordination.</p>" +
    "<p style=\"margin:0 0 10px;\">For schedule information and updates, visit: <a href=\"" + SITE_BASE + "\" style=\"color:#7A1220;\">God Knew Her Name March on Washington</a></p>" +
    "<p style=\"margin:0 0 10px;\">For Special Events information, visit the <a href=\"" + SITE_BASE + "special-events/\" style=\"color:#7A1220;\">Special Events page</a>.</p>" +
    "</td></tr>";
  h += "</table></td></tr></table>";
  return h;
}

// The printable tickets: a standalone HTML document converted to
// PDF through Drive, one ticket per page. Each QR rides as a
// base64 data URI when its PNG fetch succeeded; the artwork rides
// as its public URL. The PDF carries the site name only — the QR
// carries the link (gate 6).
function ticketPrintHtml(tickets, pngs) {
  var art = SITE_BASE + "assets/phoenix-tree.png";
  var body = "";
  for (var i = 0; i < tickets.length; i++) {
    var ticket = tickets[i];
    var p = ticketPanelLines(ticket.event);
    var qrImg = "";
    if (pngs[i]) {
      try {
        qrImg = "<img src=\"data:image/png;base64," + Utilities.base64Encode(pngs[i].getBytes()) + "\" width=\"180\" height=\"180\" alt=\"\">";
      } catch (err) { qrImg = ""; }
    }
    body += "<div class=\"ticket\">" +
      "<img class=\"art\" src=\"" + art + "\" alt=\"The Phoenix Tree, artwork for the march\">" +
      "<h1>GOD KNEW HER NAME</h1>" +
      "<p class=\"sub\">MARCH ON WASHINGTON</p>" +
      "<div class=\"ribbon\">FREE TICKET</div>" +
      "<div class=\"panel\">" + p.d1 + "<br><span style=\"font-size:17px\">" + p.d2 + "</span><br>" + p.d3 + "<br>" + p.d4 + "</div>" +
      "<p style=\"font-size:13px;color:#4A4642;margin:8px 0 0\">" + p.loc + "</p>" +
      "<div class=\"label\" style=\"margin-top:14px\">REGISTERED TO</div>" +
      "<div class=\"name\" style=\"font-size:" + ticketNamePx(ticket.name) + "px;margin-top:3px\">" + esc(ticket.name) + "</div>" +
      (ticket.place ? "<div>" + esc(ticket.place) + "</div>" : "") +
      (qrImg ? "<div style=\"margin-top:14px\">" + qrImg + "</div>" : "") +
      "<div class=\"label\" style=\"margin-top:8px\">TICKET NUMBER</div>" +
      "<div class=\"tnum\">" + esc(ticket.number) + "</div>" +
      "<div class=\"info\">" +
      "<p>October 21–24, 2027<br>Washington, DC<br>Prayer Vigil: Friday, October 22, 2027<br>March and Rally: Saturday, October 23, 2027</p>" +
      "<p>Keep this confirmation as your free ticket.</p>" +
      "<p>Event locations, access arrangements and programming remain subject to applicable approvals and coordination.</p>" +
      "<p>God Knew Her Name March on Washington</p>" +
      "</div>" +
      "</div>";
  }
  return "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
    "<title>God Knew Her Name March on Washington — Tickets</title>" +
    "<style>body{font-family:Georgia,'Times New Roman',serif;color:#33302E;margin:24px}" +
    ".ticket{max-width:640px;margin:0 auto;border:2px solid #A7A7B3;padding:24px;text-align:center;page-break-after:always}" +
    ".ticket:last-child{page-break-after:auto}" +
    ".art{width:150px}" +
    "h1{color:#7A1220;font-size:26px;letter-spacing:2px;margin:6px 0 2px}" +
    ".sub{letter-spacing:5px;font-size:12px;color:#4A4642;margin:0 0 12px}" +
    ".ribbon{background:#7A1220;color:#fff;letter-spacing:4px;font-size:13px;padding:8px 6px}" +
    ".panel{border:1px solid #C9BBA3;background:#FBF7EF;padding:10px 8px;margin-top:12px}" +
    ".label{color:#8E8E9C;font-size:10px;letter-spacing:4px}" +
    ".name{color:#7A1220;font-style:italic}" +
    ".tnum{font-size:18px;font-weight:bold;letter-spacing:1px}" +
    ".info{text-align:left;font-size:13px;line-height:1.55;margin-top:18px}</style></head><body>" +
    body + "</body></html>";
}

// ---- result pages: rendered from the real outcome ----
// kind: success | error | oversize (submission over the size limits;
// shorten and resubmit) | email (invalid address) | email-recorded |
// confirmation (recorded, confirmation could not be sent; team
// alerted) | confirmation-unalerted | record-failed (the sheet write
// failed; the team holds the submission by email as its recovery
// record).