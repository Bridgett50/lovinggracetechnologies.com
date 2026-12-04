/**
 * GKHN registration safeguards (proposed, NON-PRODUCTION).
 *
 * Branch: gkhn-registration-safeguards. Not deployed. Not wired into the live
 * Apps Script project "GKHN Website Forms" (Version 5).
 *
 * Purpose: add the safeguards that the deployed endpoint was reported to lack,
 * as a guard layer that runs BEFORE the existing ticket logic and records
 * delivery state AFTER it. The existing ticket allocation, HTML/PDF ticket
 * generation, claim pages and recovery handling are not replaced.
 *
 * Integration (wired on this branch in V5GuardWiring.gs, NON-PRODUCTION):
 *   1. The doPost wrapper in V5GuardWiring.gs, for guarded Attend requests:
 *        var guard = GkhnSafeguards.beginRegistration(params, services,
 *          { submissionId: placeholder, releaseAfterReserve: true });
 *      - guard.proceed === false: the wrapper answers (duplicate replay as the
 *        success page; IN_PROGRESS, RECOVERY_PENDING, busy, validation or review
 *        as the recoverable error page). V5 is not called.
 *      - guard.proceed === true: the guard has RELEASED the script lock after
 *        reserving, because V5 takes the script lock itself and script locks are
 *        not re-entrant. The durable IN_PROGRESS ledger row, not the lock, blocks
 *        a second copy of the same attempt while V5 runs. After V5 returns, the
 *        wrapper calls GkhnSafeguards.completeRegistration(guard, outcome,
 *        services), which takes the lock again to record the outcome.
 *   2. Recovery and reconciliation are editor-run functions in V5GuardWiring.gs
 *      (gkhnRecoverFailedConfirmations, gkhnReconcileStaleRequests). No
 *      time-driven trigger is installed.
 *
 * services (injected; real Apps Script objects in production, mocks in tests):
 *   lock        LockService.getScriptLock()
 *   cache       CacheService.getScriptCache()
 *   props       PropertiesService.getScriptProperties()
 *   idemSheet   sheet "Idempotency Log"   (durable request ledger)
 *   deliverySheet sheet "Delivery Log"    (email/PDF delivery state)
 *   now()       Date
 *   uuid()      Utilities.getUuid()
 *
 * No attendee names or email addresses are written to the ledger, the delivery
 * log or error text. Log lines carry submission IDs and keyed hashes only.
 */
var GkhnSafeguards = (function () {
  'use strict';

  var PUBLIC_FORM_TOKEN = 'gkhn-site-form-v1'; // public anti-spam value already in page HTML, not a credential
  var MAX_PER_FREE_EVENT = 6;
  var LOCK_WAIT_MS = 20000;
  var RESULT_TTL_SECONDS = 21600; // 6 hours, CacheService maximum
  var MAX_DELIVERY_ATTEMPTS = 5;

  // Free events. The labels are the exact checkbox values on the Attend page.
  var FREE_EVENTS = [
    { key: 'vigil', qtyField: 'tickets_vigil', label: 'Prayer Vigil \u2014 Friday, October 22, 2027', ticketEvent: 'Prayer Vigil' },
    { key: 'march', qtyField: 'tickets_march', label: 'March and Rally \u2014 Saturday, October 23, 2027', ticketEvent: 'March and Rally' }
  ];
  var PAID_SPECIAL_EVENTS = [
    'Fireside Chat \u2014 Thursday, October 21, 2027',
    'The Ball \u2014 Saturday evening, October 23, 2027',
    'Prayer Brunch \u2014 Sunday, October 24, 2027'
  ];

  var IDEMPOTENCY_HEADERS = ['Request key', 'Submission ID', 'State', 'Payload fingerprint', 'Created', 'Updated', 'Result summary'];
  var DELIVERY_HEADERS = ['Submission ID', 'Channel', 'State', 'Attempts', 'Last attempt', 'Last error class', 'Updated'];

  function first(params, name) {
    var v = params ? params[name] : undefined;
    if (Object.prototype.toString.call(v) === '[object Array]') return v.length ? v[0] : undefined;
    return v;
  }
  function all(params, name) {
    var v = params ? params[name] : undefined;
    if (v === undefined || v === null) return [];
    return Object.prototype.toString.call(v) === '[object Array]' ? v.slice() : [v];
  }
  function str(v) { return v === undefined || v === null ? '' : String(v); }

  // Keyed digest so stored fingerprints cannot be reversed to an email by guessing.
  function digest(text, services) {
    var key = services.props.getProperty('GKHN_FINGERPRINT_KEY');
    if (!key) throw new Error('GKHN_FINGERPRINT_KEY script property is not set');
    var bytes = Utilities.computeHmacSha256Signature(String(text), key);
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var b = (bytes[i] + 256) % 256;
      out += (b < 16 ? '0' : '') + b.toString(16);
    }
    return out;
  }

  function maskEmail(email) {
    var s = str(email);
    var at = s.indexOf('@');
    if (at < 1) return s ? '***' : '';
    return s.charAt(0) + '***' + s.substring(at);
  }

  // ---------- Ticket quantity validation (server side) ----------
  // Accepts only the strings "0".."6". Rejects omitted, blank, negative,
  // decimal, exponent, leading plus, and anything above 6.
  function parseQuantity(raw) {
    if (raw === undefined || raw === null) return { ok: false, reason: 'omitted' };
    var s = String(raw);
    if (!/^[0-6]$/.test(s)) return { ok: false, reason: 'invalid' };
    return { ok: true, value: Number(s) };
  }

  function validateAttendTickets(params) {
    var errors = [];
    var quantities = {};
    for (var i = 0; i < FREE_EVENTS.length; i++) {
      var ev = FREE_EVENTS[i];
      var q = parseQuantity(first(params, ev.qtyField));
      if (!q.ok) errors.push({ field: ev.qtyField, code: q.reason === 'omitted' ? 'QUANTITY_OMITTED' : 'QUANTITY_INVALID' });
      quantities[ev.key] = q.ok ? q.value : null;
    }
    if (!errors.length && quantities.vigil === 0 && quantities.march === 0) {
      errors.push({ field: 'tickets_vigil,tickets_march', code: 'NO_TICKETS_SELECTED' });
    }
    // Paid special events are separate; they never produce free tickets.
    var paid = all(params, 'special_event_tickets');
    if (paid.length) errors.push({ field: 'special_event_tickets', code: 'PAID_EVENT_ON_FREE_REGISTRATION' });
    return { ok: errors.length === 0, errors: errors, quantities: quantities };
  }

  // ---------- Participation-label reconciliation ----------
  // The Attend page hides the participation checkboxes and syncs them from the
  // quantities in the browser. A direct POST can send any combination, so the
  // server recomputes the labels from the validated quantities and rejects a
  // mismatch instead of trusting the submitted labels.
  function reconcileParticipation(params, quantities) {
    var submitted = all(params, 'participation').map(function (v) { return String(v).trim(); }).filter(function (v) { return v !== ''; });
    var errors = [];
    var known = {};
    FREE_EVENTS.forEach(function (ev) { known[ev.label] = ev; });
    submitted.forEach(function (label) {
      if (!known[label]) {
        var isPaid = PAID_SPECIAL_EVENTS.indexOf(label) >= 0;
        errors.push({ field: 'participation', code: isPaid ? 'PAID_EVENT_LABEL' : 'UNKNOWN_PARTICIPATION_LABEL' });
      }
    });
    var expected = [];
    FREE_EVENTS.forEach(function (ev) { if (quantities[ev.key] > 0) expected.push(ev.label); });
    var submittedKnown = submitted.filter(function (l) { return !!known[l]; });
    var uniq = {};
    submittedKnown.forEach(function (l) { if (uniq[l]) errors.push({ field: 'participation', code: 'DUPLICATE_PARTICIPATION_LABEL' }); uniq[l] = true; });
    if (!errors.length) {
      var a = submittedKnown.slice().sort().join('|');
      var b = expected.slice().sort().join('|');
      if (a !== b) errors.push({ field: 'participation', code: 'PARTICIPATION_QUANTITY_MISMATCH' });
    }
    return { ok: errors.length === 0, errors: errors, canonical: expected };
  }

  // ---------- Required contact fields ----------
  function validateContact(params) {
    var errors = [];
    var name = str(first(params, 'name')).trim();
    var email = str(first(params, 'email')).trim();
    if (!name) errors.push({ field: 'name', code: 'REQUIRED' });
    if (name.length > 100) errors.push({ field: 'name', code: 'TOO_LONG' });
    if (!email) errors.push({ field: 'email', code: 'REQUIRED' });
    else if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push({ field: 'email', code: 'EMAIL_INVALID' });
    ['city', 'state'].forEach(function (f) {
      var v = str(first(params, f)).trim();
      if (!v) errors.push({ field: f, code: 'REQUIRED' });
      if (v.length > 100) errors.push({ field: f, code: 'TOO_LONG' });
    });
    return { ok: errors.length === 0, errors: errors };
  }

  // ---------- Request key ----------
  var KEY_RE = /^[A-Za-z0-9_-]{16,80}$/;
  // R2.1: a request without a client key is protected by a short-window check on
  // its normalized content fingerprint. Within the window a repeat with the same
  // content is treated as a retry of the earlier attempt. After the window the
  // same content is a new registration, so there is no indefinite suppression.
  // Current default: 10 minutes. This is the only copy of that duration; change
  // this one named constant to adjust the window.
  var NOKEY_WINDOW_MS = 10 * 60 * 1000;
  // R2: the request key is the client attempt key only. It is scoped to one
  // registration attempt: kept for retries of that attempt, renewed by the
  // Attend page for a deliberate new registration. The earlier email-derived
  // fallback suppressed legitimate repeat registrations indefinitely and is
  // removed. A request without a client key (a stale cached page) gets a fresh
  // server nonce, so it is processed once and never suppresses a later request.
  function requestKey(params, services) {
    var k = str(first(params, '_idempotency_key')).trim();
    if (k) {
      if (!KEY_RE.test(k)) return { ok: false, error: { field: '_idempotency_key', code: 'IDEMPOTENCY_KEY_INVALID' } };
      return { ok: true, key: 'client:' + k, source: 'client' };
    }
    return { ok: true, key: 'nokey:' + services.uuid(), source: 'none' };
  }

  // R2.1: normalized content. Text is trimmed, inner whitespace collapsed and
  // lower-cased, so "Ann  Lee" and "ann lee" are the same content.
  function normText(v) {
    return str(v).replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function payloadFingerprint(params, services) {
    var parts = [];
    ['name', 'email', 'city', 'state', 'tickets_vigil', 'tickets_march', 'group_or_bus_captain'].forEach(function (f) {
      parts.push(f + '=' + normText(first(params, f)));
    });
    parts.push('participation=' + all(params, 'participation').map(normText).filter(function (v) { return v !== ''; }).sort().join(','));
    return digest(parts.join('|'), services);
  }

  // ---------- Durable ledger (Idempotency Log sheet) ----------
  function timeMs(v) {
    if (v === '' || v === null || v === undefined) return 0;
    var t = (v instanceof Date) ? v.getTime() : new Date(v).getTime();
    return isNaN(t) ? 0 : t;
  }
  function readLedger(services) {
    var values = services.idemSheet.getDataRange().getValues();
    var map = {};
    for (var i = 1; i < values.length; i++) {
      if (values[i][0]) map[String(values[i][0])] = { row: i + 1, key: String(values[i][0]), submissionId: String(values[i][1] || ''), state: String(values[i][2] || ''), fingerprint: String(values[i][3] || ''),
        createdMs: timeMs(values[i][4]), updatedMs: Math.max(timeMs(values[i][4]), timeMs(values[i][5])) };
    }
    return map;
  }

  // R2.1: most recent ledger row with the same content fingerprint whose last
  // update is within the short window. Runs under the script lock.
  function recentFingerprintMatch(ledger, fp, services) {
    var now = services.now().getTime();
    var best = null;
    Object.keys(ledger).forEach(function (k) {
      var e = ledger[k];
      if (e.fingerprint !== fp) return;
      if (!(now - e.updatedMs <= NOKEY_WINDOW_MS)) return;
      if (!best || e.updatedMs > best.updatedMs) best = e;
    });
    return best;
  }
  function appendLedger(services, key, submissionId, state, fingerprint) {
    var t = services.now().toISOString();
    services.idemSheet.appendRow([key, submissionId, state, fingerprint, t, t, '']);
  }
  function updateLedger(services, entry, state, summary) {
    services.idemSheet.getRange(entry.row, 3).setValue(state);
    services.idemSheet.getRange(entry.row, 6).setValue(services.now().toISOString());
    if (summary !== undefined) services.idemSheet.getRange(entry.row, 7).setValue(summary);
  }

  function cachedResult(services, key) {
    var raw = services.cache.get('gkhn:idem:' + key);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function cacheResult(services, key, result) {
    services.cache.put('gkhn:idem:' + key, JSON.stringify(result), RESULT_TTL_SECONDS);
  }

  function response(status, code, extra) {
    var r = { status: status, code: code };
    if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; });
    return r;
  }

  /**
   * Validate and reserve one registration request.
   * Returns { proceed, submissionId, response, context }.
   */
  function beginRegistration(params, services, options) {
    params = params || {};
    options = options || {};
    // V5 wiring: the existing V5 code takes the script lock itself in
    // rateLimited, logSubmission, issueTickets and the Resends queue.
    // Apps Script script locks are not re-entrant, so when the guard sits in
    // front of V5 it releases the lock once the request is reserved
    // (options.releaseAfterReserve). The durable IN_PROGRESS ledger row, not
    // the lock, then blocks a second copy of the same request.
    var releaseAfterReserve = options.releaseAfterReserve === true;
    if (str(first(params, '_honey')) !== '') {
      // Same behaviour as the existing endpoint: pretend success, store nothing.
      return { proceed: false, response: response('ok', 'ACCEPTED') };
    }
    if (str(first(params, '_form')) !== 'attend') {
      return { proceed: false, response: response('error', 'NOT_ATTEND_FORM') };
    }
    if (str(first(params, '_token')) !== PUBLIC_FORM_TOKEN) {
      return { proceed: false, response: response('error', 'FORM_TOKEN_INVALID') };
    }
    var errors = [];
    var contact = validateContact(params);
    errors = errors.concat(contact.errors);
    var tickets = validateAttendTickets(params);
    errors = errors.concat(tickets.errors);
    if (tickets.ok) {
      var rec = reconcileParticipation(params, tickets.quantities);
      errors = errors.concat(rec.errors);
      var canonical = rec.canonical;
    }
    var rk = requestKey(params, services);
    if (!rk.ok) errors.push(rk.error);
    if (errors.length) {
      return { proceed: false, response: response('error', 'VALIDATION_FAILED', { errors: errors }) };
    }

    var got = services.lock.tryLock(LOCK_WAIT_MS);
    if (!got) return { proceed: false, response: response('retry', 'BUSY_TRY_AGAIN') };
    var keepLock = false;
    try {
      var fp = payloadFingerprint(params, services);
      var ledger = readLedger(services);
      var prior = ledger[rk.key];
      if (!prior && rk.source === 'none') {
        // R2.1: no client key. Fall back to the short-window content check.
        prior = recentFingerprintMatch(ledger, fp, services);
      }
      if (prior) {
        if (prior.fingerprint !== fp) {
          return { proceed: false, response: response('error', 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_DATA') };
        }
        if (prior.state === 'COMPLETED') {
          var cached = cachedResult(services, prior.key) || { submissionId: prior.submissionId };
          return { proceed: false, duplicate: true, response: response('ok', 'DUPLICATE_REPLAY', cached) };
        }
        if (prior.state === 'IN_PROGRESS') {
          // An earlier attempt stopped between reservation and outcome recording.
          // R4: a bounded reconciliation (reconcileStaleRequests) checks the
          // submission, the ticket records and the delivery state, and moves the
          // row to the matching state. It never issues tickets. Until then the
          // retry is refused.
          return { proceed: false, response: response('retry', 'REQUEST_IN_PROGRESS', { submissionId: prior.submissionId }) };
        }
        if (prior.state === 'RECOVERY_PENDING') {
          // R8: V5 holds an administrative recovery record for this attempt.
          return { proceed: false, response: response('retry', 'RECOVERY_PENDING', { submissionId: prior.submissionId }) };
        }
        if (prior.state === 'FAILED_BEFORE_ALLOCATION') {
          // Nothing was allocated; allow this retry to proceed on the same row.
          updateLedger(services, prior, 'IN_PROGRESS');
          if (options.submissionId && options.submissionId !== prior.submissionId) {
            // V5 creates a new submission ID on every POST; a retry of a request
            // that failed before allocation is recorded under the new ID.
            services.idemSheet.getRange(prior.row, 2).setValue(options.submissionId);
            prior.submissionId = options.submissionId;
          }
          keepLock = !releaseAfterReserve;
          // Use the existing ledger row id, not a freshly minted nokey: id.
          // completeRegistration looks up context.key; a new id would miss the
          // row, throw, and let a second V5 allocation stand.
          return { proceed: true, submissionId: prior.submissionId, context: { key: prior.key, quantities: tickets.quantities, participation: canonical, lockHeld: !releaseAfterReserve, keySource: rk.source } };
        }
        return { proceed: false, response: response('retry', 'REQUEST_NEEDS_REVIEW', { submissionId: prior.submissionId }) };
      }
      var submissionId = options.submissionId || ('SUB-' + services.uuid());
      appendLedger(services, rk.key, submissionId, 'IN_PROGRESS', fp);
      keepLock = !releaseAfterReserve; // when held: released by completeRegistration or releaseGuardLock
      return { proceed: true, submissionId: submissionId, context: { key: rk.key, quantities: tickets.quantities, participation: canonical, lockHeld: !releaseAfterReserve, keySource: rk.source } };
    } finally {
      if (!keepLock) services.lock.releaseLock();
    }
  }

  /**
   * Record the outcome of the existing ticket logic.
   * outcome = {
   *   allocated: true|false,           // existing logic stored the submission and tickets
   *   tickets: [{ number, event }],    // tickets issued by the existing allocator
   *   email: 'sent'|'failed'|'unknown',
   *   pdf: 'generated'|'failed'|'not_applicable',
   *   result: {...}                    // safe data to replay (ticket numbers, claim page link)
   * }
   */
  function completeRegistration(guard, outcome, services) {
    if (!guard || !guard.proceed) throw new Error('completeRegistration called without a reserved request');
    outcome = outcome || {};
    var acquiredHere = false;
    if (!(guard.context && guard.context.lockHeld)) {
      acquiredHere = services.lock.tryLock(LOCK_WAIT_MS);
      if (!acquiredHere) throw new Error('Could not acquire lock to record outcome');
    }
    try {
      var ledger = readLedger(services);
      var entry = ledger[guard.context.key];
      if (!entry) throw new Error('Ledger row missing for reserved request');
      if (!outcome.allocated) {
        // R8: when V5 created an administrative recovery record (RECORDING FAILED
        // email or a Resends row) the attempt is held as RECOVERY_PENDING. A retry
        // is not processed until the team has reconciled that record.
        var held = outcome.recoveryPending ? 'RECOVERY_PENDING' : 'FAILED_BEFORE_ALLOCATION';
        updateLedger(services, entry, held);
        return { state: held };
      }
      var integrity = checkAllocationIntegrity(guard.context.quantities, outcome.tickets || [], services);
      updateLedger(services, entry, integrity.ok ? 'COMPLETED' : 'ALLOCATION_MISMATCH', JSON.stringify({ tickets: (outcome.tickets || []).length, integrity: integrity.ok }));
      recordDelivery(services, guard.submissionId, 'email', outcome.email === 'sent' ? 'SENT' : (outcome.email === 'unknown' ? 'UNKNOWN' : 'FAILED'));
      if (outcome.pdf && outcome.pdf !== 'not_applicable') {
        recordDelivery(services, guard.submissionId, 'pdf', outcome.pdf === 'generated' ? 'SENT' : (outcome.pdf === 'unknown' ? 'UNKNOWN' : 'FAILED'));
      }
      var safe = sanitizeResult(outcome.result || {});
      safe.submissionId = guard.submissionId;
      if (integrity.ok) cacheResult(services, guard.context.key, safe);
      return { state: integrity.ok ? 'COMPLETED' : 'ALLOCATION_MISMATCH', integrity: integrity };
    } finally {
      if (guard.context) guard.context.lockHeld = false;
      services.lock.releaseLock();
    }
  }

  /** Release the lock kept by a reserved request if completeRegistration was not reached. */
  function releaseGuardLock(guard, services) {
    if (guard && guard.context && guard.context.lockHeld) {
      guard.context.lockHeld = false;
      services.lock.releaseLock();
    }
  }

  // ---------- Allocation integrity ----------
  // Confirms the tickets the existing allocator issued match the requested
  // per-event quantities, have unique numbers, and do not collide with any
  // ticket number already in the Ticket List.
  function checkAllocationIntegrity(quantities, tickets, services) {
    var problems = [];
    var seen = {};
    var perEvent = { 'Prayer Vigil': 0, 'March and Rally': 0 };
    tickets.forEach(function (t) {
      var n = str(t.number);
      if (!/^GKHN-\d{6}$/.test(n)) problems.push({ code: 'TICKET_NUMBER_FORMAT', ticket: n });
      if (seen[n]) problems.push({ code: 'DUPLICATE_TICKET_IN_BATCH', ticket: n });
      seen[n] = true;
      if (perEvent[t.event] === undefined) problems.push({ code: 'UNKNOWN_TICKET_EVENT', ticket: n });
      else perEvent[t.event] += 1;
    });
    if (perEvent['Prayer Vigil'] !== quantities.vigil) problems.push({ code: 'VIGIL_COUNT_MISMATCH', expected: quantities.vigil, actual: perEvent['Prayer Vigil'] });
    if (perEvent['March and Rally'] !== quantities.march) problems.push({ code: 'MARCH_COUNT_MISMATCH', expected: quantities.march, actual: perEvent['March and Rally'] });
    if (services && services.existingTicketNumbers) {
      var existing = services.existingTicketNumbers();
      Object.keys(seen).forEach(function (n) { if (existing[n] > 1) problems.push({ code: 'TICKET_NUMBER_ALREADY_USED', ticket: n }); });
    }
    return { ok: problems.length === 0, problems: problems };
  }

  // ---------- Delivery log and recovery ----------
  function recordDelivery(services, submissionId, channel, state) {
    var sheet = services.deliverySheet;
    var values = sheet.getDataRange().getValues();
    var t = services.now().toISOString();
    for (var i = 1; i < values.length; i++) {
      if (String(values[i][0]) === submissionId && String(values[i][1]) === channel) {
        sheet.getRange(i + 1, 3).setValue(state);
        sheet.getRange(i + 1, 4).setValue(Number(values[i][3] || 0) + 1);
        sheet.getRange(i + 1, 5).setValue(t);
        sheet.getRange(i + 1, 7).setValue(t);
        return;
      }
    }
    sheet.appendRow([submissionId, channel, state, 1, t, '', t]);
  }

  /**
   * Retry failed email or PDF deliveries without issuing new tickets.
   * senders.email(submissionId) and senders.pdf(submissionId) must be idempotent
   * on the sender side where possible and return 'sent', 'failed' or 'unknown'.
   * UNKNOWN (for example a timeout after the send call) is never retried
   * automatically; it is flagged for reconciliation.
   */
  function retryFailedDeliveries(services, senders) {
    var sheet = services.deliverySheet;
    var got = services.lock.tryLock(LOCK_WAIT_MS);
    if (!got) return { skipped: true, reason: 'BUSY' };
    var summary = { retried: 0, sent: 0, failed: 0, unknown: 0, exhausted: 0 };
    try {
      var values = sheet.getDataRange().getValues();
      for (var i = 1; i < values.length; i++) {
        var submissionId = String(values[i][0] || '');
        var channel = String(values[i][1] || '');
        var state = String(values[i][2] || '');
        var attempts = Number(values[i][3] || 0);
        if (!submissionId || state !== 'FAILED') continue;
        if (attempts >= MAX_DELIVERY_ATTEMPTS) { summary.exhausted++; continue; }
        var fn = senders[channel];
        if (!fn) continue;
        var result;
        try { result = fn(submissionId); } catch (e) { result = 'failed'; sheet.getRange(i + 1, 6).setValue(errorClass(e)); }
        summary.retried++;
        var newState = result === 'sent' ? 'SENT' : (result === 'unknown' ? 'UNKNOWN' : 'FAILED');
        sheet.getRange(i + 1, 3).setValue(newState);
        sheet.getRange(i + 1, 4).setValue(attempts + 1);
        var t = services.now().toISOString();
        sheet.getRange(i + 1, 5).setValue(t);
        sheet.getRange(i + 1, 7).setValue(t);
        if (newState === 'SENT') summary.sent++; else if (newState === 'UNKNOWN') summary.unknown++; else summary.failed++;
      }
      return summary;
    } finally {
      services.lock.releaseLock();
    }
  }

  function errorClass(e) {
    var m = String(e && e.message || e || '');
    if (/quota/i.test(m)) return 'QUOTA';
    if (/timeout|timed out/i.test(m)) return 'TIMEOUT';
    return 'ERROR';
  }

  // ---------- Attendee data protection ----------
  function sanitizeResult(result) {
    var out = {};
    Object.keys(result).forEach(function (k) {
      if (/email|name|claim_?key|phone/i.test(k)) return; // never replay personal data or claim keys
      out[k] = result[k];
    });
    return out;
  }

  // Sheet formula injection guard for values written to spreadsheets.
  function sanitizeCell(v) {
    var s = str(v);
    return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  }

  return {
    FREE_EVENTS: FREE_EVENTS,
    PAID_SPECIAL_EVENTS: PAID_SPECIAL_EVENTS,
    IDEMPOTENCY_HEADERS: IDEMPOTENCY_HEADERS,
    DELIVERY_HEADERS: DELIVERY_HEADERS,
    MAX_PER_FREE_EVENT: MAX_PER_FREE_EVENT,
    parseQuantity: parseQuantity,
    validateAttendTickets: validateAttendTickets,
    reconcileParticipation: reconcileParticipation,
    validateContact: validateContact,
    beginRegistration: beginRegistration,
    completeRegistration: completeRegistration,
    releaseGuardLock: releaseGuardLock,
    checkAllocationIntegrity: checkAllocationIntegrity,
    retryFailedDeliveries: retryFailedDeliveries,
    maskEmail: maskEmail,
    sanitizeCell: sanitizeCell,
    NOKEY_WINDOW_MS: NOKEY_WINDOW_MS
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = GkhnSafeguards;
