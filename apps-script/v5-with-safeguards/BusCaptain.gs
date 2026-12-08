// Separate boarding register. Never writes to the Ticket List.
var GKHN_BUS_HEADERS_ = ["Bus ID", "Code hash", "Roster and arrivals"];

function gkhnBusEnabled_() {
  return PropertiesService.getScriptProperties().getProperty("GKHN_BUS_CAPTAIN_ENABLED") === "true";
}

function gkhnBusSheet_(create) {
  var book = logBook();
  var sheet = book.getSheetByName("Bus Captain Check-in");
  if (!sheet && create) {
    sheet = book.insertSheet("Bus Captain Check-in");
    sheet.appendRow(GKHN_BUS_HEADERS_);
  }
  if (!sheet) return null;
  var actual = sheet.getRange(1, 1, 1, 3).getValues()[0];
  if (actual.join("|") !== GKHN_BUS_HEADERS_.join("|")) throw new Error("Bus sheet headers changed");
  return sheet;
}

function gkhnBusCodeHash_(code) {
  var secret = PropertiesService.getScriptProperties().getProperty("GKHN_BUS_CAPTAIN_KEY");
  if (!secret || secret.length < 32) throw new Error("Bus key unavailable");
  return Utilities.base64Encode(Utilities.computeHmacSha256Signature(code, secret));
}

function gkhnBusRows_(sheet) {
  var count = sheet ? sheet.getLastRow() - 1 : 0;
  return count > 0 ? sheet.getRange(2, 1, count, 3).getValues() : [];
}

function gkhnBusLocked_(operation) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, message: "Check-in is busy. Try again." };
  try { return operation(); } finally { lock.releaseLock(); }
}

// Editor-only provisioning. Bus ID is public-facing, while the returned
// code is shared privately with this bus's captain. Never log the code.
function gkhnProvisionBus_(busId, capacity, passengerNames) {
  if (!gkhnBusEnabled_()) throw new Error("Bus check-in is disabled");
  if (typeof busId !== "string" || !/^[A-Z0-9][A-Z0-9-]{1,31}$/.test(busId) ||
      !Number.isInteger(capacity) || capacity < 1 || capacity > 100 ||
      !Array.isArray(passengerNames) || !passengerNames.length || passengerNames.length > capacity ||
      passengerNames.some(function (name) {
        return typeof name !== "string" || !name.trim() || name.length > 100 || /[\r\n]/.test(name);
      })) throw new Error("Invalid bus ID, capacity or roster");
  return gkhnBusLocked_(function () {
    var sheet = gkhnBusSheet_(true);
    if (gkhnBusRows_(sheet).some(function (row) { return row[0] === busId; })) throw new Error("Bus ID already exists");
    var code = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "").toLowerCase();
    var state = { capacity: capacity, version: 0, riders: passengerNames.map(function (name, index) {
      return { id: String(index + 1), name: name.trim(), present: false };
    }) };
    sheet.appendRow([busId, gkhnBusCodeHash_(code), JSON.stringify(state)]);
    SpreadsheetApp.flush();
    return { ok: true, bus: busId, code: code };
  });
}

// Editor-only revocation. The latest saved roster remains available to staff.
function gkhnRevokeBus_(busId) {
  return gkhnBusLocked_(function () {
    var sheet = gkhnBusSheet_(false);
    var index = gkhnBusRows_(sheet).findIndex(function (row) { return row[0] === busId; });
    if (index < 0) return { ok: false, message: "Bus was not found." };
    sheet.getRange(index + 2, 2).setValue("");
    SpreadsheetApp.flush();
    return { ok: true };
  });
}

function gkhnBusRead_(code) {
  if (!gkhnBusEnabled_() || typeof code !== "string" || !/^[0-9a-f]{64}$/.test(code)) return null;
  var hash = gkhnBusCodeHash_(code);
  var sheet = gkhnBusSheet_(false);
  var rows = gkhnBusRows_(sheet);
  var match = rows.map(function (row, index) { return { row: row, index: index }; })
    .filter(function (entry) { return entry.row[1] === hash; });
  if (match.length !== 1) return null;
  var row = match[0].row;
  return { sheet: sheet, row: match[0].index + 2, bus: row[0], state: JSON.parse(row[2]) };
}

function gkhnBusView_(entry) {
  return { ok: true, bus: entry.bus, capacity: entry.state.capacity,
    version: entry.state.version, riders: entry.state.riders };
}

function gkhnBusCaptainOpen(code) {
  var entry = gkhnBusRead_(code);
  return entry ? gkhnBusView_(entry) : { ok: false, message: "That captain code is unavailable." };
}

function gkhnBusCaptainSave(code, expectedVersion, presentIds) {
  if (!Number.isInteger(expectedVersion) || !Array.isArray(presentIds) ||
      presentIds.length > 100 || presentIds.some(function (id) {
        return typeof id !== "string" || !/^[1-9][0-9]{0,2}$/.test(id);
      }) || new Set(presentIds).size !== presentIds.length) return { ok: false, message: "Invalid passenger selection." };
  return gkhnBusLocked_(function () {
    var entry = gkhnBusRead_(code);
    if (!entry) return { ok: false, message: "That captain code is unavailable." };
    if (entry.state.version !== expectedVersion) {
      var latest = gkhnBusView_(entry);
      latest.ok = false;
      latest.conflict = true;
      latest.message = "The roster changed on another device. Review the updated list and apply your changes again.";
      return latest;
    }
    var allowed = new Set(entry.state.riders.map(function (rider) { return rider.id; }));
    if (presentIds.some(function (id) { return !allowed.has(id); })) return { ok: false, message: "Invalid passenger selection." };
    var present = new Set(presentIds);
    var changed = false;
    entry.state.riders.forEach(function (rider) {
      var next = present.has(rider.id);
      if (rider.present !== next) { rider.present = next; changed = true; }
    });
    if (changed) {
      entry.state.version++;
      entry.state.updated = new Date().toISOString();
      entry.sheet.getRange(entry.row, 3).setValue(JSON.stringify(entry.state));
      SpreadsheetApp.flush();
    }
    return gkhnBusView_(entry);
  });
}

function gkhnBusCaptainPage_() {
  if (!gkhnBusEnabled_()) return HtmlService.createHtmlOutput("<p>Bus check-in is unavailable.</p>");
  return HtmlService.createHtmlOutputFromFile("BusCaptainView")
    .setTitle("Bus captain check-in | God Knew Her Name")
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}
