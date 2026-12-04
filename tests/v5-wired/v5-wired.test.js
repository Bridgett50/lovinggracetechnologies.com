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
test('baseline: apps-script/v5-source is byte-identical to the supplied V5 source', { skip: !fs.existsSync('/workspace/gkhn-tech/v5-source') }, () => {
  for (const f of ['Code.gs', 'p2.gs', 'p3.gs', 'p4.gs', 'p5.gs', 'p6.gs', 'p7.gs', 'p8.gs']) {
    const a = crypto.createHash('sha256').update(fs.readFileSync(path.join('/workspace/gkhn-tech/v5-source', f))).digest('hex');
    const b = crypto.createHash('sha256').update(fs.readFileSync(path.join(BASE, f))).digest('hex');
    assert.equal(b, a, f);
  }
});

test('wired copy: only p3.gs differs from V5, and only by the rename and three observation lines', () => {
  for (const f of ['Code.gs', 'p2.gs', 'p4.gs', 'p5.gs', 'p6.gs', 'p7.gs', 'p8.gs']) {
    assert.equal(fs.readFileSync(path.join(WIRED, f), 'utf8'), fs.readFileSync(path.join(BASE, f), 'utf8'), f);
  }
  const base = fs.readFileSync(path.join(BASE, 'p3.gs'), 'utf8').split('\n');
  const wired = fs.readFileSync(path.join(WIRED, 'p3.gs'), 'utf8').split('\n');
  const added = wired.filter((l, i) => !base.includes(l));
  const removed = base.filter((l) => !wired.includes(l));
  assert.deepEqual(removed.map((l) => l.trim()), ['function doPost(e) {']);
  const code = added.filter((l) => l.trim() && !l.trim().startsWith('//'));
  assert.deepEqual(code.map((l) => l.trim()).sort(), [
    'function gkhnV5DoPost_(e, observe) {',
    'if (observe) observe.mails.push({ to: String(visitorEmail), ok: false });',
    'if (observe) observe.mails.push({ to: String(visitorEmail), ok: true, attachments: !!(mailOptions && mailOptions.attachments) });',
    'if (observe) observe.submissionId = submissionId;'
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
test('duplicate: V5 alone records a double submit twice; the wired copy records it once (derived key)', () => {
  const b = loadProject(BASE, { props: PROPS });
  b.sandbox.doPost(attend()); b.sandbox.doPost(attend());
  assert.equal(submissions(b).length, 2);
  assert.equal(tickets(b).length, 6);

  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend());
  const second = w.sandbox.doPost(attend());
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
  w.sandbox.doPost(attend());
  // Simulate a crash after reservation: set the ledger state back to IN_PROGRESS.
  w.sheet('Idempotency Log').getRange(2, 3).setValue('IN_PROGRESS');
  const out = w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1);
  assert.equal(tickets(w).length, 3);
  assert.match(pageText(out), /Something went wrong/);
});

// ---------------- quantities ----------------
for (const [v, m, ok] of [['0', '0', false], ['7', '0', false], ['-1', '1', false], ['1.5', '1', false], ['6', '6', true], ['0', '1', true], ['', '', false]]) {
  test(`quantities: vigil=${JSON.stringify(v)} march=${JSON.stringify(m)} handled as in V5 (${ok ? 'accepted' : 'not accepted'})`, () => {
    const b = loadProject(BASE, { props: PROPS });
    const w = loadProject(WIRED, { props: PROPS });
    const ob = b.sandbox.doPost(attend({ tickets_vigil: v, tickets_march: m, participation: [] }));
    const ow = w.sandbox.doPost(attend({ tickets_vigil: v, tickets_march: m, participation: [] }));
    assert.equal(tickets(w).length, tickets(b).length);
    assert.equal(submissions(w).length, submissions(b).length);
    assert.equal(pageText(ow), pageText(ob));
    const received = submissions(w).filter((r) => String(r[col(w, 'Submissions', 'Status')]) === 'RECEIVED').length;
    assert.equal(received, ok ? 1 : 0);
  });
}

test('quantities: legacy "tickets" from a stale page maps to the March and Rally, same as V5', () => {
  const b = loadProject(BASE, { props: PROPS });
  const w = loadProject(WIRED, { props: PROPS });
  const legacy = { tickets: '2', participation: [MARCH_LABEL] };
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

test('quantities: mixed legacy and per-event fields follow the V5 INCOMPLETE path and are not reserved', () => {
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

test('participation: blank labels are left as submitted and duplicate protection still applies', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.sandbox.doPost(attend({ participation: [] }));
  w.sandbox.doPost(attend({ participation: [] }));
  const pc = col(w, 'Submissions', 'participation');
  assert.equal(submissions(w).length, 1);
  if (pc >= 0) assert.equal(String(submissions(w)[0][pc] || ''), '');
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
test('email failure: V5 queues a resend; the wired copy logs email FAILED in the Delivery Log', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  const out = w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1, 'registration recorded');
  assert.equal(tickets(w).length, 3, 'tickets issued');
  assert.equal(rows(w, 'Resends').length, 1, 'V5 resend queue row');
  const d = delivery(w).map((r) => [r[1], r[2]]).sort();
  assert.deepEqual(d, [['email', 'FAILED'], ['pdf', 'FAILED']]);
  assert.equal(ledger(w)[0][2], 'COMPLETED', 'allocation completed even though the email failed');
  assert.match(pageText(out), /confirmation email could not be sent|has not been sent yet/);
});

test('email failure: a repeat of the same request does not issue tickets or queue another resend', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  w.sandbox.MailApp.sendEmail = function (to) { if (String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend());
  w.sandbox.doPost(attend());
  assert.equal(tickets(w).length, 3);
  assert.equal(rows(w, 'Resends').length, 1);
});

test('PDF failure: email goes out without the PDF; Delivery Log shows pdf FAILED and email SENT', () => {
  const w = loadProject(WIRED, { props: PROPS });
  w.state.pdfMode = 'fail';
  w.sandbox.doPost(attend());
  const vm = visitorMails(w, 'synthetic1@example.test');
  assert.equal(vm.length, 1);
  assert.ok(!vm[0].options.attachments);
  assert.deepEqual(delivery(w).map((r) => [r[1], r[2]]).sort(), [['email', 'SENT'], ['pdf', 'FAILED']]);
});

test('quota exhausted: V5 quota path unchanged; Delivery Log marks the confirmation FAILED', () => {
  const b = loadProject(BASE, { props: PROPS });
  const w = loadProject(WIRED, { props: PROPS });
  b.state.quota = 0; w.state.quota = 0;
  const ob = b.sandbox.doPost(attend());
  const ow = w.sandbox.doPost(attend());
  assert.equal(pageText(ow).replace(/GKHN-\d{6}/g, 'N').replace(/[0-9a-f]{64}/g, 'K'), pageText(ob).replace(/GKHN-\d{6}/g, 'N').replace(/[0-9a-f]{64}/g, 'K'));
  assert.equal(tickets(w).length, 3);
  assert.deepEqual(delivery(w).map((r) => [r[1], r[2]]).sort(), [['email', 'FAILED'], ['pdf', 'FAILED']]);
});

// ---------------- record failures ----------------
test('record failure: when the Submissions write fails, the ledger allows a later retry', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const ss = w.logbook;
  const origInsert = ss.insertSheet.bind(ss);
  let created = null;
  ss.insertSheet = function (n) { const s = origInsert(n); if (n === 'Submissions') { s.failAppend = 1; created = s; } return s; };
  w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 0);
  assert.equal(ledger(w)[0][2], 'FAILED_BEFORE_ALLOCATION');
  ss.insertSheet = origInsert;
  if (created) created.failAppend = 0;
  w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 1, 'retry after a failed record is processed');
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
test('configuration: without GKHN_FINGERPRINT_KEY the guard steps aside and V5 runs unchanged', () => {
  const b = loadProject(BASE, { props: { TICKET_LIST_BACKFILL_V1: 'done' } });
  const w = loadProject(WIRED, { props: { TICKET_LIST_BACKFILL_V1: 'done' } });
  const ob = b.sandbox.doPost(attend()); const ow = w.sandbox.doPost(attend());
  w.sandbox.doPost(attend());
  assert.equal(submissions(w).length, 2, 'no duplicate protection without the key');
  assert.equal(ledger(w).length, 0);
  assert.equal(pageText(ow).includes('Your Free Ticket'), pageText(ob).includes('Your Free Ticket'));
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

test('recovery: manual confirmation retry resends through V5 resendTicket only for FAILED rows', () => {
  const w = loadProject(WIRED, { props: PROPS });
  const orig = w.sandbox.MailApp.sendEmail;
  let fail = true;
  w.sandbox.MailApp.sendEmail = function (to) { if (fail && String(to) === 'synthetic1@example.test') throw new Error('synthetic mail failure'); return orig.apply(this, arguments); };
  w.sandbox.doPost(attend());
  fail = false;
  const before = visitorMails(w, 'synthetic1@example.test').length;
  const summary = w.sandbox.gkhnRetryFailedConfirmationEmails();
  assert.equal(summary.resentOneTicket, 1);
  assert.ok(visitorMails(w, 'synthetic1@example.test').length > before);
  assert.equal(tickets(w).length, 3, 'retry issues no new tickets');
  assert.deepEqual(delivery(w).filter((r) => r[1] === 'email').map((r) => r[2]), ['RESENT_ONE_TICKET']);
});
