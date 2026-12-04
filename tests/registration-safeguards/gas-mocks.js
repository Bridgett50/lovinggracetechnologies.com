/**
 * In-memory mocks of the Apps Script services used by the safeguards.
 * Synthetic data only. Nothing here talks to Google.
 */
'use strict';
const crypto = require('crypto');

class MockSheet {
  constructor(name, headers) {
    this.name = name;
    this.rows = headers ? [headers.slice()] : [];
    this.failNextAppend = false;
  }
  getDataRange() {
    const self = this;
    return { getValues: () => self.rows.map((r) => r.slice()) };
  }
  appendRow(row) {
    if (this.failNextAppend) { this.failNextAppend = false; throw new Error('storage failure (synthetic)'); }
    this.rows.push(row.slice());
  }
  getRange(r, c) {
    const self = this;
    return {
      setValue(v) {
        while (self.rows.length < r) self.rows.push([]);
        self.rows[r - 1][c - 1] = v;
      },
      getValue() { return (self.rows[r - 1] || [])[c - 1]; }
    };
  }
  getLastRow() { return this.rows.length; }
}

// LockService mock: non-blocking tryLock like the real service when the lock is held.
class MockLock {
  constructor() { this.held = false; this.acquisitions = 0; this.refusals = 0; }
  tryLock() {
    if (this.held) { this.refusals++; return false; }
    this.held = true; this.acquisitions++; return true;
  }
  releaseLock() { this.held = false; }
}

class MockCache {
  constructor() { this.store = new Map(); }
  get(k) { return this.store.has(k) ? this.store.get(k) : null; }
  put(k, v) { this.store.set(k, v); }
  remove(k) { this.store.delete(k); }
}

class MockProps {
  constructor(init) { this.store = new Map(Object.entries(init || {})); }
  getProperty(k) { return this.store.has(k) ? this.store.get(k) : null; }
  setProperty(k, v) { this.store.set(k, String(v)); }
}

// MailApp mock: captures messages locally and never sends.
class MockMail {
  constructor() { this.sent = []; this.mode = 'ok'; }
  sendEmail(msg) {
    if (this.mode === 'quota') throw new Error('Service invoked too many times for one day: email quota (synthetic)');
    if (this.mode === 'fail') throw new Error('Mail failure (synthetic)');
    if (this.mode === 'timeout') throw new Error('Timeout (synthetic)');
    this.sent.push(msg);
  }
}

function installUtilities() {
  global.Utilities = {
    getUuid: () => crypto.randomUUID(),
    computeHmacSha256Signature: (value, key) => Array.from(crypto.createHmac('sha256', key).update(String(value)).digest()).map((b) => (b > 127 ? b - 256 : b))
  };
}

function makeServices(options) {
  options = options || {};
  installUtilities();
  const S = require('../../apps-script/registration-safeguards/RegistrationSafeguards.gs');
  return {
    lock: new MockLock(),
    cache: new MockCache(),
    props: new MockProps({ GKHN_FINGERPRINT_KEY: options.fingerprintKey || 'synthetic-test-key-not-a-secret' }),
    idemSheet: new MockSheet('Idempotency Log', S.IDEMPOTENCY_HEADERS),
    deliverySheet: new MockSheet('Delivery Log', S.DELIVERY_HEADERS),
    mail: new MockMail(),
    now: () => new Date("2026-12-04T05:00:00Z"),
    uuid: () => crypto.randomUUID()
  };
}

module.exports = { MockSheet, MockLock, MockCache, MockProps, MockMail, makeServices, installUtilities };
