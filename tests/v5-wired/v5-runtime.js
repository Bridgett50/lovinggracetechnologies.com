/**
 * Isolated Apps Script runtime for the V5 source (synthetic data only).
 * Loads the .gs files of a folder into one vm context, in editor order,
 * with in-memory Google service mocks. Nothing here talks to Google and
 * no email leaves the process.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

class Sheet {
  constructor(name) { this.name = name; this.rows = []; this.failAppend = 0; }
  _ensure(r, c) { while (this.rows.length < r) this.rows.push([]); const row = this.rows[r - 1]; while (row.length < c) row.push(''); }
  appendRow(row) {
    if (this.failAppend > 0) { this.failAppend--; throw new Error('synthetic sheet write failure'); }
    this.rows.push(row.slice());
    return this;
  }
  getLastRow() { for (let i = this.rows.length - 1; i >= 0; i--) { if (this.rows[i].some((v) => v !== '' && v !== null && v !== undefined)) return i + 1; } return 0; }
  getLastColumn() { let m = 0; this.rows.forEach((r) => { for (let i = r.length - 1; i >= 0; i--) { if (r[i] !== '' && r[i] !== null && r[i] !== undefined) { m = Math.max(m, i + 1); break; } } }); return m; }
  getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
  getRange(r, c, nr, nc) {
    const self = this; nr = nr || 1; nc = nc || 1;
    return {
      getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const src = self.rows[r - 1 + i] || []; const v = src[c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; },
      getValue() { return this.getValues()[0][0]; },
      setValue(v) { self._ensure(r, c); self.rows[r - 1][c - 1] = v; return this; },
      setValues(vals) { vals.forEach((row, i) => row.forEach((v, j) => { self._ensure(r + i, c + j); self.rows[r - 1 + i][c - 1 + j] = v; })); return this; }
    };
  }
}

class Spreadsheet {
  constructor(id, name) { this.id = id; this.name = name; this.sheets = []; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getId() { return this.id; }
}

// Non-re-entrant script lock, like Apps Script LockService: a second
// acquisition by the same execution while held fails (times out).
class Lock {
  constructor() { this.held = false; this.acquisitions = 0; this.reentrantAttempts = 0; }
  waitLock() { if (this.held) { this.reentrantAttempts++; throw new Error('Lock timeout: Could not obtain lock (synthetic)'); } this.held = true; this.acquisitions++; }
  tryLock() { if (this.held) { this.reentrantAttempts++; return false; } this.held = true; this.acquisitions++; return true; }
  releaseLock() { this.held = false; }
  hasLock() { return this.held; }
}

function loadProject(dir, options) {
  options = options || {};
  const logbook = new Spreadsheet('synthetic-logbook', 'GKHN Website Form Submissions');
  const lock = new Lock();
  const cache = new Map();
  const props = new Map(Object.entries(Object.assign({ LOG_SHEET_ID: logbook.id }, options.props || {})));
  const mails = [];
  const driveFiles = [];
  const sharing = [];
  const trashed = [];
  const state = { mailMode: 'ok', quota: 100, pdfMode: 'ok', sharingMode: 'ok', trashMode: 'ok' };

  const MailApp = {
    sendEmail(a, b, c, d) {
      if (state.mailMode === 'fail') throw new Error('synthetic mail failure');
      if (typeof a === 'object') { mails.push(a); return; }
      mails.push({ to: a, subject: b, body: c, options: d || {} });
    },
    getRemainingDailyQuota() { return state.quota; }
  };
  const fileObj = (id, content) => ({
    getId: () => id,
    setName(name) { const f = driveFiles.find((x) => x.id === id); if (f) f.name = name; return this; },
    setTrashed() { if (state.trashMode === 'fail') throw new Error('synthetic trash failure'); const f = driveFiles.find((x) => x.id === id); if (f) f.trashed = true; trashed.push(id); return this; },
    setSharing(access, permission) {
      if (state.sharingMode === 'fail') throw new Error('synthetic sharing failure');
      sharing.push({ id, access, permission });
      return this;
    },
    getAs(mime) { if (state.pdfMode === 'fail') throw new Error('synthetic pdf failure'); return { mime, content, setName() { return this; } }; },
    getBlob() { return { content }; }
  });
  const DriveApp = {
    createFile(blob) { const id = 'drive-' + (driveFiles.length + 1); driveFiles.push({ id, blob, name: '', trashed: false }); return fileObj(id, blob && blob.content); },
    getFileById(id) { return fileObj(id, ''); }
  };
  const sandbox = {
    console,
    SpreadsheetApp: { flush() {}, openById: (id) => { if (id === logbook.id) return logbook; throw new Error('unknown spreadsheet'); }, create: () => logbook },
    LockService: { getScriptLock: () => lock, getDocumentLock: () => lock },
    CacheService: { getScriptCache: () => ({ get: (k) => (cache.has(k) ? cache.get(k) : null), put: (k, v) => cache.set(k, String(v)), remove: (k) => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, String(v)), deleteProperty: (k) => props.delete(k) }) },
    MailApp,
    DriveApp,
    UrlFetchApp: { fetch: () => ({ getBlob: () => ({}) }) },
    HtmlService: { createHtmlOutput: (html) => ({ html: String(html), getContent: () => String(html) }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(String(v)).digest()).map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (content, type, name) => ({ content, type, name, setName() { return this; }, getBytes: () => Buffer.from(String(content)) }),
      formatDate: (d, tz, fmt) => new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d),
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      base64Decode: (s) => Array.from(Buffer.from(String(s), 'base64'))
    }
  };
  vm.createContext(sandbox);
  const order = ['Code.gs', 'p2.gs', 'p3.gs', 'p4.gs', 'p5.gs', 'p6.gs', 'p7.gs', 'p8.gs', 'RegistrationSafeguards.gs', 'V5GuardWiring.gs', 'BusCaptain.gs'];
  const present = fs.readdirSync(dir);
  for (const f of order) {
    if (!present.includes(f)) continue;
    vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), sandbox, { filename: f });
  }
  sandbox.DriveApp.Access = { PRIVATE: 'PRIVATE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' };
  sandbox.DriveApp.Permission = { NONE: 'NONE', VIEW: 'VIEW' };
  return { sandbox, logbook, lock, cache, props, mails, state, driveFiles, sharing, trashed, sheet: (n) => logbook.getSheetByName(n) };
}

// Build an Apps Script POST event like a browser form post (all values arrays).
function postEvent(fields) {
  const parameters = {}; const parameter = {};
  Object.keys(fields).forEach((k) => {
    const v = fields[k];
    parameters[k] = Array.isArray(v) ? v.map(String) : [String(v)];
    parameter[k] = parameters[k][0];
  });
  return { parameter, parameters };
}

module.exports = { loadProject, postEvent, Sheet };
