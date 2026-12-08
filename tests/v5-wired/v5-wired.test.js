/**
 * Registration safeguards wired in front of the real Version 5 source.
 * Isolated Node harness, synthetic data only. No Google call, no email sent.
 *
 * For every scenario the unmodified V5 baseline (apps-script/v5-source) and
 * the wired copy (apps-script/v5-with-safeguards) are run side by side, so
 * any behaviour change outside the intended safeguards is visible.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadProject, postEvent } = require('./v5-runtime.js');

const ROOT = path.join(__dirname, '..', '..', 'apps-script');
const BASE = path.join(ROOT, 'v5-source');
const WIRED = path.join(ROOT, 'v5-with-safeguards');
const SITE = 'https://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/';
const VIGIL_LABEL = 'Prayer Vigil \u2014 Friday, October 22, 2027';
const MARCH_LABEL = 'March and Rally \u2014 Saturday, October 23, 2027';
const PROPS = { GKHN_FINGERPRINT_KEY: 'synthetic-test-key-not-a-secret', TICKET_LIST_BACKFILL_V1: 'done' };

function attend(extra) {
  return postEvent(Object.assign({
    _form: 'attend', _token: 'gkhn-site-form-v1', _next: SITE + 'attend/?sent=1',
    name: 'Synthetic Person', email: 'synthetic1@example.test', city: 'Chicago', state: 'IL',
    participation: [VIGIL_LABEL, MARCH_LABEL], tickets_vigil: '1', tickets_march: '2'
  }, extra || {}));
}
function rows(rt, name) { const s = rt.sheet(name); return s ? s.rows.slice(1) : []; }
function header(rt, name) { const s = rt.sheet(name); return s ? s.rows[0].map(String) : []; }
function col(rt, name, h) { return header(rt, name).indexOf(h); }
function submissions(rt) { return rows(rt, 'Submissions'); }
function tickets(rt) { return rows(rt, 'Ticket List'); }
function issuedFor(rt, sid) { const c = col(rt, 'Ticket List', 'Submission ID'); return tickets(rt).filter((r) => String(r[c]) === sid); }
function ledger(rt) { return rows(rt, 'Idempotency Log'); }
function delivery(rt) { return rows(rt, 'Delivery Log'); }
function visitorMails(rt, email) { return rt.mails.filter((m) => String(m.to).toLowerCase() === email); }
// Normalises values that are random on every run in V5 itself: ticket numbers,
// claim keys (64 hex) and the QR drawings (SVG paths, PNG base64) built from them.
function pageText(out) {
  const s = out && out.getContent ? out.getContent() : String(out);
  return s.replace(/GKHN-\d{6}/g, 'N')
    .replace(/[0-9a-f]{64}/g, 'K')
    .replace(/ d="[^"]*"/g, ' d="QR"')
    .replace(/base64,[A-Za-z0-9+/=]+/g, 'base64,PNG');
}
function sidOfFirstSubmission(rt) { const c = col(rt, 'Submissions', 'Submission ID'); return String(submissions(rt)[0][c]); }

// ---------------- source fidelity ----------------
// The V5 baseline is vendored in the repo at apps-script/v5-source. Its SHA-256
// hashes are pinned here, so this test always runs (never skips) and fails if
// any baseline file changes. The hashes equal those of the supplied V5 source.
const V5_BASELINE_SHA256 = {
  'Code.gs': '111e6e297f72d5f931717ce2db59d7a5fc7810771a1df200d7199100dbc99595',
  'p2.gs': '8817899014e311d674912c172e7baa04280dd455511b82834eac4fefa9c1a170',
  'p3.gs': '32760cdb31af81e67f5ba778f0d8edbc2860a9028f7ef899696e04ff0a88df4e',
  'p4.gs': '326b72c52c5b12b7f638576a09d13767231389a508dd597c50a0ebbfb4acb817',
  'p5.gs': 'f9592e0c10c04610f1e6fadb7be3d4e8b525450515d157bd5c31ae0abc1caf2e',
  'p6.gs': '97943a60fc85766409181f19167aec3e625ba73c15d9246c3fae3ca98dba12cf',
  'p7.gs': '20dfc09a47074b756109c824cb26af9919a76b026b1f2ef9b2b5ab1e8cfada6a',
  'p8.gs': '164fc2c1c9eaf0a03aa8dfdb855e82e41a5c6922fbad8bb3238116207e26bef7'
};
test('baseline: apps-script/v5-source (vendored in the repo) matches the pinned V5 source hashes', () => {
  for (const [f, expected] of Object.entries(V5_BASELINE_SHA256)) {
    const b = crypto.createHash('sha256').update(fs.readFileSync(path.join(BASE, f))).digest('hex');
    assert.equal(b, expected, f);
  }
});

test('wired copy: only p3.gs and the opt-in ticket presentation differ from V5', () => {
  for (const f of ['Code.gs', 'p2.gs', 'p4.gs', 'p5.gs', 'p7.gs', 'p8.gs']) {
    assert.equal(fs.readFileSync(path.join(WIRED, f), 'utf8'), fs.readFileSync(path.join(BASE, f), 'utf8'), f);
  }
  const base = fs.readFileSync(path.join(BASE, 'p3.gs'), 'utf8').split('\n');
  const wired = fs.readFileSync(path.join(WIRED, 'p3.gs'), 'utf8').split('\n');
  const added = wired.filter((l, i) => !base.includes(l));
  const removed = base.filter((l) => !wired.includes(l));
  assert.deepEqual(removed.map((l) => l.trim()), ['function doPost(e) {', 'if (ticket && alertedF) return ticketPage(form.next, ticketsArr, "queued");']);
  const code = added.filter((l) => l.trim() && !l.trim().startsWith('//'));
  assert.deepEqual(code.map((l) => l.trim()).sort(), [
    'function gkhnV5DoPost_(e, observe) {',
    'if (p.captain === "1") return gkhnBusCaptainPage_();',
    'if (ticket && (alertedF || ticketDownloadPilotEnabled_())) return ticketPage(form.next, ticketsArr, alertedF ? "queued" : "none");',
    'if (observe) observe.mails.push({ to: String(visitorEmail), ok: false, error: String(err) });',
    'if (observe) observe.mails.push({ to: String(visitorEmail), ok: true, attachments: !!(mailOptions && mailOptions.attachments) });',
    'if (observe) observe.submissionId = submissionId;',
    'if (observe) observe.tickets = ticketsArr;',
    // R4: share the submission ID with the guard before any row is written.
    'if (observe && typeof observe.onSubmissionId === "function") {',
    'try { observe.onSubmissionId(submissionId); } catch (ignore) {}'
  ].sort());
});

test('wired copy: public doPost is the guard wrapper and it calls the renamed V5 doPost', () => {
  const rt = loadProject(WIRED, { props: PROPS });
  assert.match(rt.sandbox.doPost.toString(), /gkhnV5DoPost_\(e, observe\)/);
  assert.equal(typeof rt.sandbox.gkhnV5DoPost_, 'function');
  const b = loadProject(BASE, { props: PROPS });
  assert.equal(typeof b.sandbox.gkhnV5DoPost_, 'undefined');
});

// ---------------- normal registration ----------------
test('attend: a normal registration issues the same tickets, records and emails as V5', () => {
  const b = loadProject(BASE, { props: PROPS });
  const w = loadProject(WIRED, { props: PROPS });
  const ob = b.sandbox.doPost(attend());
  const ow = w.sandbox.doPost(attend());
  assert.equal(submissions(b).length, 1);
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(b).length, 3);
  assert.equal(tickets(w).length, 3);
  const ev = (rt) => tickets(rt).map((r) => r[9]).sort();
  assert.deepEqual(ev(w), ev(b));
  assert.deepEqual(ev(w), ['March and Rally', 'March and Rally', 'Prayer Vigil']);
  assert.deepEqual(w.mails.map((m) => m.to), b.mails.map((m) => m.to));
  assert.equal(pageText(ow).replace(/GKHN-\d{6}/g, 'N').replace(/[0-9a-f]{64}/g, 'K'), pageText(ob).replace(/GKHN-\d{6}/g, 'N').replace(/[0-9a-f]{64}/g, 'K'));
  assert.equal(ledger(w).length, 1);
  assert.equal(ledger(w)[0][2], 'COMPLETED');
  assert.equal(ledger(w)[0][1], sidOfFirstSubmission(w), 'ledger carries the V5 submission ID');
  assert.deepEqual(delivery(w).map((r) => [r[1], r[2]]).sort(), [['email', 'SENT'], ['pdf', 'SENT']]);
  assert.equal(w.lock.reentrantAttempts, 0, 'no nested script-lock attempt');
  assert.equal(w.lock.held, false, 'lock released at the end');
});

// ---------------- duplicates ----------------
test('duplicate: V5 alone records a double submit twice; the wired copy records a retry of the same attempt once (client attempt key)', () => {
  const b = loadProject(BASE, { props: PROPS });
  b.sandbox.doPost(attend()); b.sandbox.doPost(attend());
  assert.equal(submissions(b).length, 2);
  assert.equal(tickets(b).length, 6);

  const w = loadProject(WIRED, { props: PROPS });
  const k = { _idempotency_key: 'attempt-key-000000000001' };
  w.sandbox.doPost(attend(k));
  const second = w.sandbox.doPost(attend(k));
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, 1);
  assert.match(pageText(second), /Your submission has been sent/);
  assert.doesNotMatch(pageText(second), /GKHN-\d{6}/, 'replay page shows no ticket numbers');
});

test('duplicate: a client idempotency key blocks the repeat even if the browser retries', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const key = 'client-key-0123456789abcdef';
  w.sandbox.doPost(attend({ _idempotency_key: key }));
  w.sandbox.doPost(attend({ _idempotency_key: key }));
  w.sandbox.doPost(attend({ _idempotency_key: key }));
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
  assert.match(String(ledger(w)[0][0]), /^client:/);
});

test('duplicate: same client key with different data is refused, nothing written', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const key = 'client-key-0123456789abcdef';
  w.sandbox.doPost(attend({ _idempotency_key: key }));
  const out = w.sandbox.doPost(attend({ _idempotency_key: key, tickets_march: '3' }));
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
  assert.match(pageText(out), /Something went wrong/);
});

test('duplicate: two different people with different emails both register', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend());
  w.sandbox.doPost(attend({ email: 'synthetic2@example.test', name: 'Second Synthetic' }));
  assert.equal(submissions(w).length, 2);
  assert.equal(tickets(w).length, 6);
  const nums = tickets(w).map((r) => r[0]);
  assert.equal(new Set(nums).size, nums.length, 'ticket numbers unique');
});

test('duplicate: a request abandoned between reservation and outcome is not processed again (IN_PROGRESS)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const k = { _idempotency_key: 'attempt-key-000000000002' };
  w.sandbox.doPost(attend(k));
  // Simulate a crash after reservation: set the ledger state back to IN_PROGRESS.
  w.sheet('Idempotency Log').getRange(2, 3).setValue('IN_PROGRESS');
  const out = w.sandbox.doPost(attend(k));
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
  assert.match(pageText(out), /Something went wrong/);
});

// ---------------- quantities ----------------
for (const [v, m, ok] of [['0', '0', false], ['7', '0', false], ['-1', '1', false], ['1.5', '1', false], ['6', '6', true], ['0', '1', true], ['', '', false]]) {
  test(`quantities: vigil=${JSON.stringify(v)} march=${JSON.stringify(m)} ${ok ? 'accepted as in V5' : 'refused by the guard before V5 (R5)'}`, () => {
    const b = loadProject(BASE, { props: PROPS });
    const w = loadProject(WIRED, { props: PROPS });
    const ob = b.sandbox.doPost(attend({ tickets_vigil: v, tickets_march: m, participation: [] }));
    const ow = w.sandbox.doPost(attend({ tickets_vigil: v, tickets_march: m, participation: [] }));
    assert.equal(tickets(w).length, 0 + (ok ? tickets(b).length : 0));
    if (ok) {
      assert.equal(submissions(w).length, submissions(b).length);
      assert.equal(pageText(ow), pageText(ob));
    } else {
      // R5: no fallthrough. Nothing recorded, nothing forwarded, no ticket.
      assert.equal(submissions(w).length, 0);
      assert.equal(w.mails.length, 0);
      assert.equal(ledger(w).length, 0);
      assert.match(pageText(ow), /Something went wrong/);
    }
    const received = submissions(w).filter((r) => String(r[col(w, 'Submissions', 'Status')]) === 'RECEIVED').length;
    assert.equal(received, ok ? 1 : 0);
  });
}

test('quantities: legacy "tickets" from a stale page maps to the March and Rally, same as V5', () => {
  const b = loadProject(BASE, { props: PROPS });
  const w = loadProject(WIRED, { props: PROPS });
  const legacy = { tickets: '2', participation: [MARCH_LABEL], _idempotency_key: 'attempt-key-legacy-00001' };
  const e1 = attend(legacy); delete e1.parameters.tickets_vigil; delete e1.parameters.tickets_march; delete e1.parameter.tickets_vigil; delete e1.parameter.tickets_march;
  const e2 = attend(legacy); delete e2.parameters.tickets_vigil; delete e2.parameters.tickets_march; delete e2.parameter.tickets_vigil; delete e2.parameter.tickets_march;
  b.sandbox.doPost(e1); w.sandbox.doPost(e2);
  assert.equal(tickets(b).length, 2);
  assert.equal(tickets(w).length, 2);
  assert.deepEqual(tickets(w).map((r) => r[9]), ['March and Rally', 'March and Rally']);
  assert.equal(ledger(w).length, 1, 'legacy request is still protected');
  w.sandbox.doPost(e2);
  assert.equal(tickets(w).length, 2, 'legacy repeat is a duplicate');
});

test('quantities: mixed legacy and per-event fields are refused by the guard before V5 (R5) and are not reserved', () => {
  const b = loadProject(BASE, { props: PROPS });
  const w = loadProject(WIRED, { props: PROPS });
  const ob = b.sandbox.doPost(attend({ tickets: '2' }));
  const ow = w.sandbox.doPost(attend({ tickets: '2' }));
  assert.equal(tickets(w).length, tickets(b).length);
  assert.equal(pageText(ow), pageText(ob));
  assert.equal(ledger(w).length, 0);
});

// ---------------- participation ----------------
test('participation: labels that contradict the quantities are reconciled before V5 stores them', () => {
  const b = loadProject(BASE, { props: PROPS });
  const w = loadProject(WIRED, { props: PROPS });
  const extra = { tickets_vigil: '2', tickets_march: '0', participation: [MARCH_LABEL] };
  b.sandbox.doPost(attend(extra)); w.sandbox.doPost(attend(extra));
  const pc = col(w, 'Submissions', 'participation');
  assert.equal(submissions(b)[0][pc], MARCH_LABEL, 'V5 stores the contradictory label');
  assert.equal(submissions(w)[0][pc], VIGIL_LABEL, 'wired copy stores the label implied by the quantities');
  assert.deepEqual(tickets(w).map((r) => r[9]), ['Prayer Vigil', 'Prayer Vigil']);
});

test('participation: blank labels are stored as the labels of the validated quantities (R7); a retry of the same attempt is a duplicate', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const k = { participation: [], _idempotency_key: 'attempt-key-000000000003' };
  w.sandbox.doPost(attend(k));
  w.sandbox.doPost(attend(k));
  const pc = col(w, 'Submissions', 'participation');
  assert.equal(submissions(w).length, 1);
  assert.equal(submissions(w)[0][pc], VIGIL_LABEL + ', ' + MARCH_LABEL);
});

// ---------------- concurrency ----------------
test('concurrency: while another execution holds the script lock, the request is refused without writing', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.lock.waitLock();
  const out = w.sandbox.doPost(attend());
  w.lock.releaseLock();
  assert.equal(submissions(w).length, 0);
  assert.equal(tickets(w).length, 0);
  assert.match(pageText(out), /Something went wrong/);
  // After the lock is free the same request succeeds once.
  w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
});

test('concurrency: the guard does not hold the script lock while V5 runs', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend());
  assert.equal(w.lock.reentrantAttempts, 0);
  assert.equal(w.lock.held, false);
});

// ---------------- email and PDF failures ----------------
test('email failure: V5 queues a resend; the wired copy logs email UNKNOWN for an uncertain send exception (R3.2)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  const out = w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1, 'registration recorded');
  assert.equal(tickets(w).length, 3, 'tickets issued');
  assert.equal(rows(w, 'Resends').length, 1, 'V5 resend queue row');
  const d = delivery(w).map((r) => [r[1], r[2]]).sort();
  assert.deepEqual(d, [['email', 'UNKNOWN'], ['pdf', 'UNKNOWN']]);
  assert.equal(ledger(w)[0][2], 'COMPLETED', 'allocation completed even though the email outcome is unknown');
  assert.match(pageText(out), /confirmation email could not be sent|has not been sent yet/);
});

test('email failure: a repeat of the same request does not issue tickets or queue another resend', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  const k = { _idempotency_key: 'attempt-key-000000000004' };
  w.sandbox.doPost(attend(k));
  w.sandbox.doPost(attend(k));
  assert.equal(tickets(w).length, 3);
  assert.equal(rows(w, 'Resends').length, 1);
});

test('PDF failure: V5 sends the email without the PDF, the Delivery Log shows pdf FAILED, and recovery sends the complete confirmation with the PDF once (R6)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.state.pdfMode = 'fail';
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-000000000005' }));
  let vm = visitorMails(w, 'synthetic1@example.test');
  assert.equal(vm.length, 1);
  assert.ok(!vm[0].options.attachments);
  assert.deepEqual(delivery(w).map((r) => [r[1], r[2]]).sort(), [['email', 'SENT'], ['pdf', 'FAILED']]);
  w.state.pdfMode = 'ok';
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.pdfRegenerated, 1);
  vm = visitorMails(w, 'synthetic1@example.test');
  assert.equal(vm.length, 1, 'confirmation already delivered is not sent again (no duplicate delivery)');
  // R6.1: admin regeneration is a separate channel; the attendee pdf row stays FAILED.
  assert.deepEqual(delivery(w).map((r) => [r[1], r[2]]).sort(), [['email', 'SENT'], ['pdf', 'FAILED'], ['pdf_admin', 'PDF_REGENERATED_FOR_TEAM']]);
  assert.equal(tickets(w).length, 3, 'recovery issues no tickets');
});

// ---------------- record failures ----------------
test('record failure: when V5 leaves an administrative recovery record, a retry of the same attempt is held as RECOVERY_PENDING (R8)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const ss = w.logbook;
  const origInsert = ss.insertSheet.bind(ss);
  let created = null;
  ss.insertSheet = function (n) { const s = origInsert(n); if (n === 'Submissions') { s.failAppend = 1; created = s; } return s; };
  const k = { _idempotency_key: 'attempt-key-000000000006' };
  w.sandbox.doPost(attend(k));
  assert.equal(submissions(w).length, 0);
  assert.equal(ledger(w)[0][2], 'RECOVERY_PENDING');
  ss.insertSheet = origInsert;
  if (created) created.failAppend = 0;
  const out = w.sandbox.doPost(attend(k));
  assert.equal(submissions(w).length, 0, 'retry not processed while the admin recovery record is open');
  assert.equal(tickets(w).length, 0);
  assert.match(pageText(out), /Something went wrong/);
  // The team reconciles the admin record and discards it: one new attempt is allowed.
  const sid = String(ledger(w)[0][1]);
  assert.equal(w.sandbox.gkhnResolveRecoveryPending(sid, 'discarded'), 'FAILED_BEFORE_ALLOCATION');
  w.sandbox.doPost(attend(k));
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
  assert.equal(ledger(w)[0][2], 'COMPLETED');
});

// ---------------- allocation integrity ----------------
test('allocation integrity: partial issuance by V5 is flagged ALLOCATION_MISMATCH for review', () => {
  const w = loadProject(WIRED, { props: PROPS });
  // Make the second Ticket List append fail inside V5 issueTickets.
  const origInsert = w.logbook.insertSheet.bind(w.logbook);
  w.logbook.insertSheet = function (n) { const s = origInsert(n); if (n === 'Ticket List') { const a = s.appendRow.bind(s); let calls = 0; s.appendRow = function (r) { calls++; if (calls === 3) throw new Error('synthetic ticket row failure'); return a(r); }; } return s; };
  w.sandbox.doPost(attend());
  assert.ok(tickets(w).length < 3);
  assert.equal(ledger(w)[0][2], 'ALLOCATION_MISMATCH');
});

// ---------------- other forms, honeypot, contract, doGet ----------------
const OTHER = {
  contact: { name: 'Synthetic', email: 'synthetic3@example.test', topic: 'General', message: 'Hello' },
  guide: { name: 'Synthetic', email: 'synthetic3@example.test' },
  volunteer: { name: 'Synthetic', email: 'synthetic3@example.test', availability: 'Weekends', experience: 'None' },
  special_events: { name: 'Synthetic', email: 'synthetic3@example.test', city: 'Chicago', state: 'IL', special_event_tickets: 'The Ball' }
};
for (const [form, fields] of Object.entries(OTHER)) {
  test(`other forms: ${form} behaves exactly as in V5 and is not guarded`, () => {
    const b = loadProject(BASE, { props: PROPS });
    const w = loadProject(WIRED, { props: PROPS });
    const next = b.sandbox.FORMS[form].next;
    const mk = () => postEvent(Object.assign({ _form: form, _token: 'gkhn-site-form-v1', _next: next }, fields));
    const ob = b.sandbox.doPost(mk()); const ow = w.sandbox.doPost(mk());
    b.sandbox.doPost(mk()); w.sandbox.doPost(mk());
    assert.equal(pageText(ow), pageText(ob));
    assert.equal(submissions(w).length, submissions(b).length);
    assert.equal(w.mails.length, b.mails.length);
    assert.equal(ledger(w).length, 0);
  });
}

test('honeypot and bad contract: identical to V5, nothing reserved', () => {
  for (const extra of [{ _honey: 'bot' }, { _token: 'wrong' }, { _next: SITE }]) {
    const b = loadProject(BASE, { props: PROPS });
    const w = loadProject(WIRED, { props: PROPS });
    const ob = b.sandbox.doPost(attend(extra)); const ow = w.sandbox.doPost(attend(extra));
    assert.equal(pageText(ow), pageText(ob), JSON.stringify(extra));
    assert.equal(submissions(w).length, 0);
    assert.equal(ledger(w).length, 0);
  }
});

test('doGet claim page: unchanged in the wired copy (valid key opens record, bad key generic page)', () => {
  const b = loadProject(BASE, { props: PROPS });
  const w = loadProject(WIRED, { props: PROPS });
  b.sandbox.doPost(attend()); w.sandbox.doPost(attend());
  const tk = (rt) => { const r = tickets(rt).find((x) => x[8]); return { t: r[0], k: r[8] }; };
  const gb = b.sandbox.doGet({ parameter: tk(b) });
  const gw = w.sandbox.doGet({ parameter: tk(w) });
  assert.equal(pageText(gw).replace(/GKHN-\d{6}/g, 'N'), pageText(gb).replace(/GKHN-\d{6}/g, 'N'));
  const bb = b.sandbox.doGet({ parameter: { t: tk(b).t, k: 'wrong' } });
  const bw = w.sandbox.doGet({ parameter: { t: tk(w).t, k: 'wrong' } });
  assert.equal(pageText(bw), pageText(bb));
  assert.equal(typeof w.sandbox.issueMissingTickets, 'function');
});

// ---------------- configuration and privacy ----------------
test('configuration: without GKHN_FINGERPRINT_KEY a valid Attend request fails closed: recoverable error, nothing recorded, no ticket (R1)', () => {
  const w = loadProject(WIRED, { props: { TICKET_LIST_BACKFILL_V1: 'done' } });
  const out = w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-000000000007' }));
  assert.equal(submissions(w).length, 0);
  assert.equal(tickets(w).length, 0);
  assert.equal(w.mails.length, 0);
  assert.match(pageText(out), /Something went wrong/);
  const cfg = w.sandbox.gkhnCheckGuardConfiguration();
  assert.equal(cfg.fingerprintKeySet, false);
  assert.equal(cfg.ready, false);
});

test('configuration: a guard exception on a valid Attend request fails closed (R1)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const vm = require('vm');
  vm.runInContext('gkhnGuardEnter_ = function () { throw new Error("synthetic guard failure"); };', w.sandbox);
  const out = w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-000000000008' }));
  assert.equal(submissions(w).length, 0);
  assert.equal(tickets(w).length, 0);
  assert.match(pageText(out), /Something went wrong/);
});

test('configuration: a guard exception on another form does not block that form', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const vm = require('vm');
  vm.runInContext('gkhnGuardEnter_ = function () { throw new Error("synthetic guard failure"); };', w.sandbox);
  const next = w.sandbox.FORMS.contact.next;
  w.sandbox.doPost(postEvent({ _form: 'contact', _token: 'gkhn-site-form-v1', _next: next, name: 'Synthetic', email: 'synthetic3@example.test', topic: 'General', message: 'Hello' }));
  assert.equal(submissions(w).length, 1);
});

test('privacy: ledger, delivery log and guard Errors rows hold no email, name or claim key', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ participation: [MARCH_LABEL], tickets_vigil: '1', tickets_march: '0' }));
  const claimKeys = tickets(w).map((r) => String(r[8])).filter(Boolean);
  for (const name of ['Idempotency Log', 'Delivery Log']) {
    const text = JSON.stringify(rows(w, name));
    assert.doesNotMatch(text, /synthetic1@example\.test|Synthetic Person/);
    claimKeys.forEach((k) => assert.ok(!text.includes(k)));
  }
  const errs = rows(w, 'Errors').filter((r) => /^guard-/.test(String(r[1])));
  errs.forEach((r) => assert.doesNotMatch(String(r[2]), /synthetic1@example\.test|Synthetic Person/));
});

// ---------------- recovery tools ----------------
test('recovery: V5 issueMissingTickets still works in the wired copy and issues only the shortfall', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const origInsert = w.logbook.insertSheet.bind(w.logbook);
  w.logbook.insertSheet = function (n) { const s = origInsert(n); if (n === 'Ticket List') { const a = s.appendRow.bind(s); let calls = 0; s.appendRow = function (r) { calls++; if (calls === 3) throw new Error('synthetic ticket row failure'); return a(r); }; } return s; };
  w.sandbox.doPost(attend());
  w.logbook.insertSheet = origInsert;
  const sid = sidOfFirstSubmission(w);
  const before = issuedFor(w, sid).length;
  const r = w.sandbox.issueMissingTickets(sid);
  assert.match(String(r), /^ISSUED/);
  assert.equal(issuedFor(w, sid).length, 3);
  assert.ok(before < 3);
});

test('recovery: a failed confirmation is recovered in full: every ticket and the PDF, one email, no new tickets (R3)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  let fail = true;
  w.sandbox.MailApp.sendEmail = function (to) { if (fail && String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-000000000009' }));
  fail = false;
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, 0);
  assert.deepEqual(delivery(w).map((r) => [r[1], r[2]]).sort(), [['email', 'UNKNOWN'], ['pdf', 'UNKNOWN']]);
  // R3.2: UNKNOWN is not auto-resent. The admin marks it not delivered first.
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sidOfFirstSubmission(w), 'not_delivered'), 'RESOLVED 2');
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.sent, 1);
  const vm = visitorMails(w, 'synthetic1@example.test');
  assert.equal(vm.length, 1, 'one complete confirmation');
  assert.ok(vm[0].options.attachments && vm[0].options.attachments.length === 1, 'PDF attached');
  const nums = tickets(w).map((r) => r[0]);
  assert.equal(nums.length, 3);
  for (const n of nums) assert.ok(vm[0].body.includes(n), 'lists ticket ' + n);
  assert.equal(tickets(w).length, 3, 'recovery issues no new tickets');
  assert.deepEqual(delivery(w).map((r) => [r[1], r[2]]).sort(), [['email', 'SENT'], ['pdf', 'SENT']]);
  w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, 1, 'no duplicate delivery');
});

test('recovery: partial issuance is held for V5 issueMissingTickets, nothing is sent (R3)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const origInsert = w.logbook.insertSheet.bind(w.logbook);
  w.logbook.insertSheet = function (n) { const s = origInsert(n); if (n === 'Ticket List') { const a = s.appendRow.bind(s); let calls = 0; s.appendRow = function (r) { calls++; if (calls === 3) throw new Error('synthetic ticket row failure'); return a(r); }; } return s; };
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-000000000010' }));
  w.logbook.insertSheet = origInsert;
  w.sandbox.MailApp.sendEmail = orig;
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sidOfFirstSubmission(w), 'not_delivered'), 'RESOLVED 2');
  const before = visitorMails(w, 'synthetic1@example.test').length;
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.heldPartial, 1);
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, before);
});

// ---------------- R2: attempt scoping ----------------
test('R2: a deliberate new registration with a new attempt key is processed, even with the same email and quantities', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-first-000001' }));
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-first-000001' })); // retry
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-second-00001' })); // deliberate new
  assert.equal(submissions(w).length, 2);
  assert.equal(tickets(w).length, 6);
});

test('R2.1: without a client key, a repeat of the same content within the short window is a duplicate', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend());
  const out = w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
  assert.match(pageText(out), /Thank|sent/i);
  assert.ok(ledger(w).every((r) => String(r[0]).startsWith('nokey:')));
});

// ---------------- R4: stale IN_PROGRESS ----------------
test('R4: stale IN_PROGRESS is reconciled from the submission, ticket and delivery records without reissuing', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-stale-000001' }));
  const led = w.sheet('Idempotency Log');
  led.getRange(2, 3).setValue('IN_PROGRESS');
  led.getRange(2, 6).setValue('2026-12-01T00:00:00.000Z');
  const before = tickets(w).length;
  const summary = w.sandbox.gkhnReconcileStaleRequests();
  assert.equal(summary.checked, 1);
  assert.equal(summary.completed, 1);
  assert.equal(ledger(w)[0][2], 'COMPLETED');
  assert.equal(tickets(w).length, before, 'no tickets issued by reconciliation');
});

test('R4: a recent IN_PROGRESS row is not touched', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-fresh-000001' }));
  w.sheet('Idempotency Log').getRange(2, 3).setValue('IN_PROGRESS');
  const summary = w.sandbox.gkhnReconcileStaleRequests();
  assert.equal(summary.checked, 0);
  assert.equal(ledger(w)[0][2], 'IN_PROGRESS');
});

test('R4: V5 shares its real submission ID before writing, so the ledger never keeps its placeholder', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-early-000001' }));
  assert.equal(submissions(w).length, 1);
  assert.equal(String(ledger(w)[0][1]), sidOfFirstSubmission(w));
  assert.ok(!String(ledger(w)[0][1]).startsWith('guard-pending-'));
});

test('R4: a stale placeholder row (early update failed) is held as RECOVERY_PENDING and a retry is refused', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-place-000001' }));
  const led = w.sheet('Idempotency Log');
  // Simulate an execution that stopped after V5 wrote, with the early update failed.
  led.getRange(2, 2).setValue('guard-pending-synthetic');
  led.getRange(2, 3).setValue('IN_PROGRESS');
  led.getRange(2, 6).setValue('2026-12-01T00:00:00.000Z');
  const before = { subs: submissions(w).length, tickets: tickets(w).length, mails: w.mails.length };
  const summary = w.sandbox.gkhnReconcileStaleRequests();
  assert.equal(summary.recoveryPending, 1);
  assert.equal(ledger(w)[0][2], 'RECOVERY_PENDING');
  const out = w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-place-000001' }));
  assert.match(pageText(out), /Something went wrong/);
  assert.equal(submissions(w).length, before.subs, 'no new submission');
  assert.equal(tickets(w).length, before.tickets, 'no new tickets');
});

// ---------------- R5: validation ----------------
test('R5: invalid email, missing name and malformed request key are refused before V5', () => {
  for (const extra of [{ email: 'not-an-email' }, { name: '' }, { _idempotency_key: 'bad key!' }, { special_event_tickets: 'The Ball' }]) {
    const w = loadProject(WIRED, { props: PROPS });
    const out = w.sandbox.doPost(attend(extra));
    assert.equal(submissions(w).length, 0, JSON.stringify(extra));
    assert.equal(tickets(w).length, 0, JSON.stringify(extra));
    assert.equal(w.mails.length, 0, JSON.stringify(extra));
    assert.match(pageText(out), /Something went wrong/);
  }
});

// =====================================================================
// Round 2 corrections: R2.1, R3.1, R3.2, R4.1, R4.2, R6.1, R8.1
// =====================================================================
function setDelivery(w, channel, state) {
  const sh = w.sheet('Delivery Log');
  const rows = sh.rows;
  for (let i = 1; i < rows.length; i++) if (String(rows[i][1]) === channel) sh.getRange(i + 1, 3).setValue(state);
}
function deliveryMap(w) { const m = {}; delivery(w).forEach((r) => { m[String(r[1])] = String(r[2]); }); return m; }
function shiftLedgerTimes(w, minutes) {
  const led = w.sheet('Idempotency Log');
  for (let i = 1; i < led.rows.length; i++) {
    for (const c of [5, 6]) {
      const t = new Date(led.rows[i][c - 1]).getTime();
      if (t) led.getRange(i + 1, c).setValue(new Date(t - minutes * 60000).toISOString());
    }
  }
}

// ---------------- R2.1 ----------------
test('R2.1: without a client key, the same content after the short window is a new registration (no indefinite suppression)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend());
  const windowMinutes = w.sandbox.GkhnSafeguards.NOKEY_WINDOW_MS / 60000;
  shiftLedgerTimes(w, windowMinutes + 1);
  w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 2);
  assert.equal(tickets(w).length, 6);
});

test('R2.1: without a client key, different content within the window is a separate registration', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend());
  w.sandbox.doPost(attend({ email: 'synthetic2@example.test' }));
  assert.equal(submissions(w).length, 2);
});

test('R2.1: a deliberate new registration with a new client key is not blocked by the content window', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend());
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-deliberate-00001' }));
  assert.equal(submissions(w).length, 2);
});

test('R2.1: a no-key retry of FAILED_BEFORE_ALLOCATION reuses the ledger row and does not issue a second submission or a second set of tickets', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.logSubmission;
  w.sandbox.logSubmission = function () { throw new Error('synthetic throw before the Submissions write'); };
  assert.throws(() => w.sandbox.doPost(attend()));
  w.sandbox.logSubmission = orig;
  assert.equal(submissions(w).length, 0);
  assert.equal(tickets(w).length, 0);
  assert.equal(ledger(w).length, 1);
  assert.equal(ledger(w)[0][2], 'FAILED_BEFORE_ALLOCATION');
  const firstKey = String(ledger(w)[0][0]);
  assert.ok(firstKey.startsWith('nokey:'));
  w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1, 'one submission after the retry');
  assert.equal(tickets(w).length, 3, 'one set of tickets after the retry');
  assert.equal(ledger(w).length, 1, 'still one ledger row');
  assert.equal(String(ledger(w)[0][0]), firstKey, 'same ledger request key');
  assert.equal(ledger(w)[0][2], 'COMPLETED');
  assert.ok(!String(ledger(w)[0][1]).startsWith('guard-pending-'));
  w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1, 'a later no-key repeat in the window is a duplicate');
  assert.equal(tickets(w).length, 3);
});

// ---------------- R3.1 ----------------
test('R3.1: a recovery run that overlaps another run does not send a second confirmation', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  let fail = true;
  let nested = null;
  w.sandbox.MailApp.sendEmail = function (to) {
    if (String(to) === 'synthetic1@example.test') {
      if (fail) throw new Error('synthetic mail failure');
      // While this send is in flight, a second recovery run starts.
      if (!nested) { nested = { started: true }; nested.result = w.sandbox.gkhnRecoverFailedConfirmations(); }
    }
    return orig.apply(this, arguments);
  };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-claim-0000001' }));
  fail = false;
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sidOfFirstSubmission(w), 'not_delivered'), 'RESOLVED 2');
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.sent, 1);
  assert.ok(nested && nested.started, 'overlapping run happened');
  assert.equal(nested.result.skippedClaimed, 1);
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, 1, 'one confirmation only');
  assert.deepEqual(deliveryMap(w), { email: 'SENT', pdf: 'SENT' });
});

test('R3.1: a recovery claim left by a stopped execution becomes UNKNOWN and is not auto-resent', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-claim-0000002' }));
  w.sandbox.MailApp.sendEmail = orig;
  const dl = w.sheet('Delivery Log');
  for (let i = 1; i < dl.rows.length; i++) {
    dl.getRange(i + 1, 3).setValue('RECOVERY_IN_PROGRESS');
    dl.getRange(i + 1, 8).setValue('recovery-stopped');
    dl.getRange(i + 1, 9).setValue(new Date(Date.now() - 20 * 60000).toISOString());
  }
  const before = visitorMails(w, 'synthetic1@example.test').length;
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.staleClaimsMarkedUnknown, 2);
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, before, 'nothing sent');
  assert.deepEqual(deliveryMap(w), { email: 'UNKNOWN', pdf: 'UNKNOWN' });
});

// ---------------- R3.2 ----------------
test('R3.2: an exception from the recovery send call is UNKNOWN, not retryable FAILED, and is never auto-resent', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-unknown-000001' }));
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sidOfFirstSubmission(w), 'not_delivered'), 'RESOLVED 2');
  let calls = 0;
  w.sandbox.MailApp.sendEmail = function (to) {
    if (String(to) === 'synthetic1@example.test') {
      calls++;
      orig.apply(this, arguments); // the message may have been accepted
      throw new Error('synthetic timeout after send');
    }
    return orig.apply(this, arguments);
  };
  const s1 = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(s1.unknown, 1);
  assert.deepEqual(deliveryMap(w), { email: 'UNKNOWN', pdf: 'UNKNOWN' });
  const s2 = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(s2.sent, 0);
  assert.equal(calls, 1, 'UNKNOWN is not retried automatically');
});

test('R3.2: a quota refusal before sending stays retryable FAILED', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-quota-0000001' }));
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sidOfFirstSubmission(w), 'not_delivered'), 'RESOLVED 2');
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('Service invoked too many times for one day: email'); return orig.apply(this, arguments); };
  const s1 = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(s1.failed, 1);
  assert.deepEqual(deliveryMap(w), { email: 'FAILED', pdf: 'FAILED' });
});

// ---------------- R4.1 ----------------
test('R4.1: stale reconciliation uses full allocation integrity: a duplicate ticket ID is ALLOCATION_MISMATCH', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-integ-00000001' }));
  const tl = w.sheet('Ticket List');
  tl.appendRow(tl.rows[tl.rows.length - 1].slice()); // same ticket number again, same submission
  const led = w.sheet('Idempotency Log');
  led.getRange(2, 3).setValue('IN_PROGRESS');
  led.getRange(2, 6).setValue('2026-12-01T00:00:00.000Z');
  const summary = w.sandbox.gkhnReconcileStaleRequests();
  assert.equal(summary.mismatch, 1);
  const note = JSON.parse(String(ledger(w)[0][6]));
  assert.equal(note.allocation, 'ALLOCATION_MISMATCH');
  assert.ok(note.allocationProblems.length > 0);
});

test('R4.1: stale reconciliation detects stored participation labels that do not match the quantities', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-integ-00000002' }));
  const sub = w.sheet('Submissions');
  const pc = sub.rows[0].indexOf('participation');
  sub.getRange(2, pc + 1).setValue('');
  const led = w.sheet('Idempotency Log');
  led.getRange(2, 3).setValue('IN_PROGRESS');
  led.getRange(2, 6).setValue('2026-12-01T00:00:00.000Z');
  w.sandbox.gkhnReconcileStaleRequests();
  const note = JSON.parse(String(ledger(w)[0][6]));
  assert.equal(note.allocation, 'ALLOCATION_MISMATCH');
  assert.ok(note.allocationProblems.includes('PARTICIPATION_LABELS_MISMATCH'));
});

test('R4.1: confirmation recovery is held when allocation integrity fails (duplicate ticket ID)', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-integ-00000003' }));
  w.sandbox.MailApp.sendEmail = orig;
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sidOfFirstSubmission(w), 'not_delivered'), 'RESOLVED 2');
  const tl = w.sheet('Ticket List');
  tl.appendRow(tl.rows[tl.rows.length - 1].slice());
  const before = visitorMails(w, 'synthetic1@example.test').length;
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.heldPartial, 1);
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, before);
});

// ---------------- R4.2 ----------------
test('R4.2: allocation complete is recorded separately from delivery: COMPLETED allocation with failed delivery', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-deliv-00000001' }));
  w.sandbox.MailApp.sendEmail = orig;
  const led = w.sheet('Idempotency Log');
  led.getRange(2, 3).setValue('IN_PROGRESS');
  led.getRange(2, 6).setValue('2026-12-01T00:00:00.000Z');
  const summary = w.sandbox.gkhnReconcileStaleRequests();
  assert.equal(summary.completed, 1, 'allocation complete');
  assert.equal(summary.deliveryNotComplete, 1);
  const note = JSON.parse(String(ledger(w)[0][6]));
  assert.equal(note.allocation, 'COMPLETED');
  // The original confirmation threw an uncertain exception, so delivery is UNKNOWN,
  // not FAILED. Allocation complete does not mean delivery complete.
  assert.equal(note.delivery.status, 'DELIVERY_UNKNOWN');
  assert.ok(note.delivery.resends >= 1, 'V5 Resends row read separately');
});

// ---------------- R6.1 ----------------
test('R6.1: admin PDF regeneration saves a private Drive file; attendee PDF delivery is a separate, explicit step', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.state.pdfMode = 'fail';
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-pdf-000000001' }));
  w.state.pdfMode = 'ok';
  const before = visitorMails(w, 'synthetic1@example.test').length;
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.pdfRegenerated, 1);
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, before, 'admin regeneration sends nothing to the attendee');
  assert.deepEqual(deliveryMap(w), { email: 'SENT', pdf: 'FAILED', pdf_admin: 'PDF_REGENERATED_FOR_TEAM' });
  const recovered = w.driveFiles.filter((f) => true);
  assert.ok(recovered.length >= 1);
  assert.ok(w.sharing.length >= 1 && w.sharing.every((s) => s.access === 'PRIVATE' && s.permission === 'NONE'), 'Drive file set private');
  const again = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(again.pdfRegenerated, 0, 'no repeated admin regeneration');

  const sid = sidOfFirstSubmission(w);
  const r = w.sandbox.gkhnDeliverPdfToAttendee(sid);
  assert.equal(r.delivered, true);
  const vm = visitorMails(w, 'synthetic1@example.test');
  assert.equal(vm.length, before + 1);
  assert.ok(vm[vm.length - 1].options.attachments && vm[vm.length - 1].options.attachments.length === 1, 'PDF attached');
  assert.deepEqual(deliveryMap(w), { email: 'SENT', pdf: 'PDF_DELIVERED_TO_ATTENDEE', pdf_admin: 'PDF_REGENERATED_FOR_TEAM' });
  const r2 = w.sandbox.gkhnDeliverPdfToAttendee(sid);
  assert.equal(r2.delivered, false, 'no second attendee delivery');
});

test('R6.1: if privacy cannot be confirmed, the generated file is trashed, the row is not marked regenerated, and the attendee is not emailed', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.state.pdfMode = 'fail';
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-pdf-privacy-001' }));
  w.state.pdfMode = 'ok';
  w.state.sharingMode = 'fail';
  const before = visitorMails(w, 'synthetic1@example.test').length;
  const filesBefore = w.driveFiles.length;
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.pdfRegenerated, 0, 'privacy was not confirmed');
  assert.equal(summary.pdfPrivacyUnconfirmed, 1);
  assert.deepEqual(deliveryMap(w), { email: 'SENT', pdf: 'FAILED', pdf_admin: 'PDF_PRIVACY_UNCONFIRMED' });
  const recovered = w.driveFiles.filter((f) => String(f.name || '').indexOf('GKHN-recovered-tickets-') === 0);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].trashed, true, 'unconfirmed file was trashed');
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, before, 'nothing sent to the attendee');
  assert.ok(filesBefore <= w.driveFiles.length);
  const admin = delivery(w).find((r) => String(r[1]) === 'pdf_admin');
  assert.equal(String(admin[5]), 'PDF_PRIVACY_UNCONFIRMED');
  const details = rows(w, 'Errors').map((r) => String(r[2]));
  assert.ok(details.some((d) => d.indexOf('the generated file was trashed') >= 0));
});

test('R6.1: if the unconfirmed file cannot be trashed, the log says it may remain and the status stays PDF_PRIVACY_UNCONFIRMED', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.state.pdfMode = 'fail';
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-pdf-trash-00001' }));
  w.state.pdfMode = 'ok';
  w.state.sharingMode = 'fail';
  w.state.trashMode = 'fail';
  const before = visitorMails(w, 'synthetic1@example.test').length;
  const summary = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(summary.pdfRegenerated, 0);
  assert.equal(summary.pdfPrivacyUnconfirmed, 1);
  assert.deepEqual(deliveryMap(w), { email: 'SENT', pdf: 'FAILED', pdf_admin: 'PDF_PRIVACY_UNCONFIRMED' });
  const admin = delivery(w).find((r) => String(r[1]) === 'pdf_admin');
  assert.equal(String(admin[5]), 'PDF_TRASH_FAILED', 'row notes that trash failed');
  const recovered = w.driveFiles.filter((f) => String(f.name || '').indexOf('GKHN-recovered-tickets-') === 0);
  assert.equal(recovered.length, 1);
  assert.notEqual(recovered[0].trashed, true, 'file was not trashed');
  const details = rows(w, 'Errors').map((r) => String(r[2]));
  assert.ok(details.some((d) => d.indexOf('could not be trashed and may remain') >= 0), 'log says the file may remain');
  assert.ok(details.every((d) => d.indexOf('the generated file was trashed') < 0), 'log does not claim the file was trashed');
  assert.ok(details.some((d) => String(d).indexOf('synthetic trash failure') >= 0), 'Errors row for the trash failure is kept');
  assert.equal(visitorMails(w, 'synthetic1@example.test').length, before, 'nothing sent to the attendee');
});

// ---------------- R8.1 ----------------
test('R8.1: an exception from V5 after it wrote an admin recovery record keeps RECOVERY_PENDING', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const ss = w.logbook;
  const origInsert = ss.insertSheet.bind(ss);
  ss.insertSheet = function (n) { const s = origInsert(n); if (n === 'Submissions') s.failAppend = 1; return s; };
  const origResult = w.sandbox.resultPage;
  w.sandbox.resultPage = function (next, kind) { if (kind === 'record-failed' || kind === 'error') throw new Error('synthetic exception after admin recovery'); return origResult(next, kind); };
  const k = { _idempotency_key: 'attempt-key-r81-000000001' };
  assert.throws(() => w.sandbox.doPost(attend(k)));
  ss.insertSheet = origInsert;
  w.sandbox.resultPage = origResult;
  assert.equal(ledger(w)[0][2], 'RECOVERY_PENDING');
  const out = w.sandbox.doPost(attend(k));
  assert.equal(submissions(w).length, 0, 'retry not processed');
  assert.match(pageText(out), /Something went wrong/);
});

test('R3.2: an exception from V5\'s original visitor confirmation is UNKNOWN and is not auto-resent', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  let visitorSends = 0;
  w.sandbox.MailApp.sendEmail = function (to) {
    if (String(to) === 'synthetic1@example.test') {
      visitorSends++;
      throw new Error('synthetic mail failure');
    }
    return orig.apply(this, arguments);
  };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-orig-unknown-01' }));
  assert.deepEqual(deliveryMap(w), { email: 'UNKNOWN', pdf: 'UNKNOWN' });
  assert.equal(visitorSends, 1);
  const after = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(after.sent, 0, 'UNKNOWN is not auto-resent');
  assert.equal(visitorSends, 1, 'recovery did not call send again');
  assert.deepEqual(deliveryMap(w), { email: 'UNKNOWN', pdf: 'UNKNOWN' });
});

test('R3.2: a quota refusal on V5\'s original visitor confirmation stays retryable FAILED', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) {
    if (String(to) === 'synthetic1@example.test') throw new Error('Service invoked too many times for one day: email');
    return orig.apply(this, arguments);
  };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-orig-quota-0001' }));
  assert.deepEqual(deliveryMap(w), { email: 'FAILED', pdf: 'FAILED' });
});

test('R3.2: UNKNOWN delivery rows change only by admin resolution', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend({ _idempotency_key: 'attempt-key-resolve-000001' }));
  // The original send threw, so the rows are already UNKNOWN (R3.2).
  assert.deepEqual(deliveryMap(w), { email: 'UNKNOWN', pdf: 'UNKNOWN' });
  const sid = sidOfFirstSubmission(w);
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sid, 'maybe'), 'UNKNOWN DECISION');
  assert.equal(w.sandbox.gkhnResolveUnknownDelivery(sid, 'not_delivered'), 'RESOLVED 2');
  assert.deepEqual(deliveryMap(w), { email: 'FAILED', pdf: 'FAILED' });
  w.sandbox.MailApp.sendEmail = orig;
  const s = w.sandbox.gkhnRecoverFailedConfirmations();
  assert.equal(s.sent, 1, 'after admin says not delivered, recovery may send');
});
