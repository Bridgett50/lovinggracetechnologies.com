/**
 * Isolated tests for the proposed registration safeguards. Synthetic data only
 * (example.test addresses). No network, no Google services, no real email.
 * Run: node --test tests/registration-safeguards/
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../apps-script/registration-safeguards/RegistrationSafeguards.gs');
const { makeServices } = require('./gas-mocks');
const { SimulatedExistingTicketSystem } = require('./simulated-ticket-system');
const { handleAttendPost } = require('./isolated-endpoint');

const VIGIL = S.FREE_EVENTS[0].label;
const MARCH = S.FREE_EVENTS[1].label;

function attend(overrides) {
  return Object.assign({
    _form: 'attend',
    _token: 'gkhn-site-form-v1',
    _honey: '',
    name: 'Synthetic Tester',
    email: 'synthetic.tester@example.test',
    city: 'Testville',
    state: 'TS',
    tickets_vigil: '1',
    tickets_march: '2',
    participation: [VIGIL, MARCH]
  }, overrides || {});
}

function setup() {
  const services = makeServices();
  const existing = new SimulatedExistingTicketSystem(services, { counterFloor: 17 });
  return { services, existing };
}

// ---------- Server-side ticket quantity validation ----------
test('quantity: accepted values 0 to 6 with at least one ticket', () => {
  for (const [v, m] of [['1', '0'], ['0', '1'], ['6', '6'], ['6', '0'], ['0', '6'], ['3', '3']]) {
    const labels = [];
    if (v !== '0') labels.push(VIGIL);
    if (m !== '0') labels.push(MARCH);
    const r = S.validateAttendTickets(attend({ tickets_vigil: v, tickets_march: m, participation: labels }));
    assert.equal(r.ok, true, `${v}/${m}`);
  }
});

test('quantity: 0/0, 7, negative, decimal, exponent, blank and omitted are rejected', () => {
  const cases = [
    [{ tickets_vigil: '0', tickets_march: '0' }, 'NO_TICKETS_SELECTED'],
    [{ tickets_vigil: '7', tickets_march: '0' }, 'QUANTITY_INVALID'],
    [{ tickets_vigil: '-1', tickets_march: '1' }, 'QUANTITY_INVALID'],
    [{ tickets_vigil: '1.5', tickets_march: '1' }, 'QUANTITY_INVALID'],
    [{ tickets_vigil: '1e0', tickets_march: '1' }, 'QUANTITY_INVALID'],
    [{ tickets_vigil: '', tickets_march: '1' }, 'QUANTITY_INVALID'],
    [{ tickets_vigil: ' 1', tickets_march: '1' }, 'QUANTITY_INVALID'],
    [{ tickets_march: '1', tickets_vigil: undefined }, 'QUANTITY_OMITTED']
  ];
  for (const [ov, code] of cases) {
    const p = attend(ov);
    if ('tickets_vigil' in ov && ov.tickets_vigil === undefined) delete p.tickets_vigil;
    const r = S.validateAttendTickets(p);
    assert.equal(r.ok, false, JSON.stringify(ov));
    assert.ok(r.errors.some((e) => e.code === code), `${JSON.stringify(ov)} expected ${code} got ${JSON.stringify(r.errors)}`);
  }
});

test('quantity: paid special events cannot ride on a free registration', () => {
  const r = S.validateAttendTickets(attend({ special_event_tickets: [S.PAID_SPECIAL_EVENTS[1]] }));
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].code, 'PAID_EVENT_ON_FREE_REGISTRATION');
});

// ---------- Participation-label reconciliation ----------
test('participation: labels must match the quantities per event', () => {
  const ok1 = S.reconcileParticipation(attend({ tickets_vigil: '2', tickets_march: '0', participation: [VIGIL] }), { vigil: 2, march: 0 });
  assert.equal(ok1.ok, true);
  const mismatch1 = S.reconcileParticipation(attend({ participation: [MARCH] }), { vigil: 2, march: 0 });
  assert.equal(mismatch1.errors[0].code, 'PARTICIPATION_QUANTITY_MISMATCH');
  const mismatch2 = S.reconcileParticipation(attend({ participation: [VIGIL, MARCH] }), { vigil: 0, march: 3 });
  assert.equal(mismatch2.errors[0].code, 'PARTICIPATION_QUANTITY_MISMATCH');
  const none = S.reconcileParticipation(attend({ participation: [] }), { vigil: 1, march: 0 });
  assert.equal(none.errors[0].code, 'PARTICIPATION_QUANTITY_MISMATCH');
  const dup = S.reconcileParticipation(attend({ participation: [VIGIL, VIGIL] }), { vigil: 1, march: 0 });
  assert.equal(dup.errors[0].code, 'DUPLICATE_PARTICIPATION_LABEL');
  const paid = S.reconcileParticipation(attend({ participation: [S.PAID_SPECIAL_EVENTS[0]] }), { vigil: 1, march: 0 });
  assert.equal(paid.errors[0].code, 'PAID_EVENT_LABEL');
  const canon = S.reconcileParticipation(attend({ participation: [MARCH, VIGIL] }), { vigil: 1, march: 1 });
  assert.deepEqual(canon.canonical, [VIGIL, MARCH]);
});

test('participation: single string value (one checkbox) is handled', () => {
  const r = S.reconcileParticipation(attend({ participation: MARCH }), { vigil: 0, march: 1 });
  assert.equal(r.ok, true);
});

// ---------- End-to-end isolated registration ----------
test('e2e: registration stores one submission and issues per-event tickets, vigil first', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000001' }), services, existing);
  assert.equal(r.code, 'REGISTERED');
  assert.equal(existing.submissions.rows.length, 2);
  assert.deepEqual(r.tickets.map((t) => t.event), ['Prayer Vigil', 'March and Rally', 'March and Rally']);
  assert.deepEqual(r.tickets.map((t) => t.number), ['GKHN-000018', 'GKHN-000019', 'GKHN-000020']);
  assert.equal(new Set(r.tickets.map((t) => t.number)).size, 3);
});

// ---------- Request-level duplicate protection ----------
test('duplicate: same idempotency key replayed returns the first result and issues no new tickets', () => {
  const { services, existing } = setup();
  const p = attend({ _idempotency_key: 'synthetic-key-0000000002' });
  const a = handleAttendPost(p, services, existing);
  const b = handleAttendPost(p, services, existing);
  const c = handleAttendPost(p, services, existing);
  assert.equal(a.code, 'REGISTERED');
  assert.equal(b.code, 'DUPLICATE_REPLAY');
  assert.equal(c.code, 'DUPLICATE_REPLAY');
  assert.equal(b.submissionId, a.submissionId);
  assert.deepEqual(b.tickets, a.tickets);
  assert.equal(existing.submissions.rows.length, 2);
  assert.equal(existing.tickets.rows.length, 4);
  assert.equal(services.mail.sent.length, 1);
});

test('duplicate: same key with different data is rejected', () => {
  const { services, existing } = setup();
  handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000003' }), services, existing);
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000003', tickets_march: '5', participation: [VIGIL, MARCH] }), services, existing);
  assert.equal(r.code, 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_DATA');
  assert.equal(existing.tickets.rows.length, 4);
});

// R2 (review of a0c7754): the email-derived fallback suppressed legitimate
// repeat registrations indefinitely and was removed. Without a client attempt
// key there is no cross-request suppression.
test('R2.1: without a client key, a repeat of the same content within the short window is a duplicate', () => {
  const { services, existing } = setup();
  const a = handleAttendPost(attend(), services, existing);
  const b = handleAttendPost(attend({ email: 'Synthetic.Tester@example.test ' }), services, existing);
  assert.equal(a.code, 'REGISTERED');
  assert.equal(b.code, 'DUPLICATE_REPLAY');
  assert.equal(existing.submissions.rows.length - 1, 1); // minus header
});

test('duplicate: malformed client key is rejected', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ _idempotency_key: 'short' }), services, existing);
  assert.equal(r.code, 'VALIDATION_FAILED');
  assert.equal(existing.submissions.rows.length, 1);
});

// ---------- Concurrency ----------
test('concurrency: a second request while the lock is held is refused without writing', () => {
  const { services, existing } = setup();
  services.lock.tryLock(); // another execution holds the script lock
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000004' }), services, existing);
  assert.equal(r.code, 'BUSY_TRY_AGAIN');
  assert.equal(services.idemSheet.rows.length, 1);
  services.lock.releaseLock();
  const r2 = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000004' }), services, existing);
  assert.equal(r2.code, 'REGISTERED');
});

test('concurrency: overlapping retry of an in-progress request does not allocate twice', () => {
  const { services, existing } = setup();
  const p = attend({ _idempotency_key: 'synthetic-key-0000000005' });
  const g1 = S.beginRegistration(p, services); // reserved, allocation not finished yet
  assert.equal(g1.proceed, true);
  assert.equal(services.lock.held, true, 'lock stays held from reservation through allocation');
  const g2 = S.beginRegistration(p, services); // retry arrives meanwhile
  assert.equal(g2.proceed, false);
  assert.equal(g2.response.code, 'BUSY_TRY_AGAIN');
  existing.allocate(p, g1.submissionId);
  S.completeRegistration(g1, { allocated: true, tickets: [{ number: 'GKHN-000018', event: 'Prayer Vigil' }, { number: 'GKHN-000019', event: 'March and Rally' }, { number: 'GKHN-000020', event: 'March and Rally' }], email: 'sent', pdf: 'generated' }, services);
  assert.equal(services.lock.held, false, 'lock released after outcome recorded');
  const g3 = S.beginRegistration(p, services);
  assert.equal(g3.response.code, 'DUPLICATE_REPLAY');
  assert.equal(existing.tickets.rows.length, 4);
});

test('concurrency: a request abandoned after reservation is not allocated again', () => {
  const { services, existing } = setup();
  const p = attend({ _idempotency_key: 'synthetic-key-0000000014' });
  const g1 = S.beginRegistration(p, services);
  S.releaseGuardLock(g1, services); // execution ended unexpectedly before outcome recording
  assert.equal(services.lock.held, false);
  const g2 = S.beginRegistration(p, services);
  assert.equal(g2.proceed, false);
  assert.equal(g2.response.code, 'REQUEST_IN_PROGRESS');
  assert.equal(existing.tickets.rows.length, 1);
});

test('concurrency: a different request waits while another holds the lock through allocation', () => {
  const { services } = setup();
  const g1 = S.beginRegistration(attend({ _idempotency_key: 'synthetic-key-0000000015' }), services);
  assert.equal(g1.proceed, true);
  const other = S.beginRegistration(attend({ email: 'other.synthetic@example.test', _idempotency_key: 'synthetic-key-0000000016' }), services);
  assert.equal(other.response.code, 'BUSY_TRY_AGAIN');
  S.releaseGuardLock(g1, services);
});

test('concurrency: many sequential distinct requests get unique ticket numbers', () => {
  const { services, existing } = setup();
  const all = [];
  for (let i = 0; i < 25; i++) {
    const r = handleAttendPost(attend({ email: `synthetic.${i}@example.test`, _idempotency_key: `synthetic-key-batch-${String(i).padStart(4, '0')}`, tickets_vigil: '2', tickets_march: '1', participation: [VIGIL, MARCH] }), services, existing);
    assert.equal(r.code, 'REGISTERED');
    all.push(...r.tickets.map((t) => t.number));
  }
  assert.equal(all.length, 75);
  assert.equal(new Set(all).size, 75);
});

// ---------- Allocation integrity ----------
test('allocation integrity: count mismatch, duplicate numbers and unknown events are detected', () => {
  const ok = S.checkAllocationIntegrity({ vigil: 1, march: 1 }, [{ number: 'GKHN-000018', event: 'Prayer Vigil' }, { number: 'GKHN-000019', event: 'March and Rally' }]);
  assert.equal(ok.ok, true);
  const short = S.checkAllocationIntegrity({ vigil: 2, march: 0 }, [{ number: 'GKHN-000018', event: 'Prayer Vigil' }]);
  assert.ok(short.problems.some((p) => p.code === 'VIGIL_COUNT_MISMATCH'));
  const dup = S.checkAllocationIntegrity({ vigil: 2, march: 0 }, [{ number: 'GKHN-000018', event: 'Prayer Vigil' }, { number: 'GKHN-000018', event: 'Prayer Vigil' }]);
  assert.ok(dup.problems.some((p) => p.code === 'DUPLICATE_TICKET_IN_BATCH'));
  const paid = S.checkAllocationIntegrity({ vigil: 1, march: 0 }, [{ number: 'GKHN-000018', event: 'The Ball' }]);
  assert.ok(paid.problems.some((p) => p.code === 'UNKNOWN_TICKET_EVENT'));
  const fmt = S.checkAllocationIntegrity({ vigil: 1, march: 0 }, [{ number: 'X-1', event: 'Prayer Vigil' }]);
  assert.ok(fmt.problems.some((p) => p.code === 'TICKET_NUMBER_FORMAT'));
});

test('allocation integrity: mismatch marks the ledger and is not replayed as success', () => {
  const { services, existing } = setup();
  const p = attend({ _idempotency_key: 'synthetic-key-0000000006' });
  const g = S.beginRegistration(p, services);
  S.completeRegistration(g, { allocated: true, tickets: [{ number: 'GKHN-000018', event: 'Prayer Vigil' }], email: 'sent', pdf: 'generated' }, services);
  const row = services.idemSheet.rows[1];
  assert.equal(row[2], 'ALLOCATION_MISMATCH');
  const again = S.beginRegistration(p, services);
  assert.equal(again.proceed, false);
  assert.equal(again.response.code, 'REQUEST_NEEDS_REVIEW');
});

// ---------- Email and PDF generation and failure recovery ----------
test('email and PDF: successful delivery sends one message with a PDF attachment', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000007' }), services, existing);
  assert.deepEqual(r.delivery, { email: 'sent', pdf: 'generated' });
  assert.equal(services.mail.sent.length, 1);
  assert.equal(services.mail.sent[0].attachments.length, 1);
  assert.ok(services.mail.sent[0].attachments[0].bytes.toString().startsWith('%PDF'));
  const states = services.deliverySheet.rows.slice(1).map((x) => [x[1], x[2]]);
  assert.deepEqual(states, [['email', 'SENT'], ['pdf', 'SENT']]);
});

test('recovery: email quota failure keeps tickets and is retried without new tickets', () => {
  const { services, existing } = setup();
  services.mail.mode = 'quota';
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000008' }), services, existing);
  assert.equal(r.code, 'REGISTERED');
  assert.equal(r.delivery.email, 'failed');
  const ticketsBefore = existing.tickets.rows.length;
  services.mail.mode = 'ok';
  const summary = S.retryFailedDeliveries(services, { email: (sid) => existing.deliver(sid).email, pdf: () => 'sent' });
  assert.equal(summary.sent, 1);
  assert.equal(existing.tickets.rows.length, ticketsBefore);
  assert.equal(services.mail.sent.length, 1);
});

test('recovery: PDF failure is logged separately and retried', () => {
  const { services, existing } = setup();
  existing.pdfMode = 'fail';
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000009' }), services, existing);
  assert.equal(r.delivery.pdf, 'failed');
  existing.pdfMode = 'ok';
  const summary = S.retryFailedDeliveries(services, { pdf: (sid) => { try { existing.renderPdf(sid); return 'sent'; } catch (e) { return 'failed'; } } });
  assert.equal(summary.sent, 1);
});

test('recovery: unknown email outcome is not retried automatically', () => {
  const { services, existing } = setup();
  services.mail.mode = 'timeout';
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000010' }), services, existing);
  assert.equal(r.delivery.email, 'unknown');
  let calls = 0;
  const summary = S.retryFailedDeliveries(services, { email: () => { calls++; return 'sent'; } });
  assert.equal(calls, 0);
  assert.equal(summary.retried, 0);
});

test('recovery: storage failure before allocation lets the same request retry safely', () => {
  const { services, existing } = setup();
  const p = attend({ _idempotency_key: 'synthetic-key-0000000011' });
  const orig = existing.allocate.bind(existing);
  existing.allocate = () => { throw new Error('storage failure (synthetic)'); };
  const r = handleAttendPost(p, services, existing);
  assert.equal(r.code, 'STORAGE_FAILED_RETRY');
  existing.allocate = orig;
  const r2 = handleAttendPost(p, services, existing);
  assert.equal(r2.code, 'REGISTERED');
  assert.equal(existing.tickets.rows.length, 4);
});

// ---------- Protection of attendee information ----------
test('privacy: ledger, delivery log and replay results contain no email, name or claim key', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000012' }), services, existing);
  const replay = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000012' }), services, existing);
  const dump = JSON.stringify([services.idemSheet.rows, services.deliverySheet.rows, replay]);
  assert.ok(!dump.includes('example.test'), 'email leaked');
  assert.ok(!dump.includes('Synthetic Tester'), 'name leaked');
  const claims = existing.tickets.rows.slice(1).map((x) => x[8]);
  claims.forEach((c) => assert.ok(!JSON.stringify(replay).includes(c), 'claim key leaked'));
  assert.equal(r.status, 'ok');
});

test('privacy: claim page shows masked email and rejects a wrong key', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ _idempotency_key: 'synthetic-key-0000000013' }), services, existing);
  const claim = existing.tickets.rows[1][8];
  const page = existing.claimPage(r.tickets[0].number, claim);
  assert.equal(page.found, true);
  assert.equal(page.email, 's***@example.test');
  assert.equal(existing.claimPage(r.tickets[0].number, 'wrong').found, false);
});

test('privacy: formula injection is neutralized for stored cells', () => {
  assert.equal(S.sanitizeCell('=IMPORTXML("x")'), "'=IMPORTXML(\"x\")");
  assert.equal(S.sanitizeCell('+1'), "'+1");
  assert.equal(S.sanitizeCell('@cmd'), "'@cmd");
  assert.equal(S.sanitizeCell('Normal Name'), 'Normal Name');
});

// ---------- Spam and token ----------
test('honeypot: filled honeypot stores nothing', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ _honey: 'bot' }), services, existing);
  assert.equal(r.code, 'ACCEPTED');
  assert.equal(existing.submissions.rows.length, 1);
  assert.equal(services.idemSheet.rows.length, 1);
});

test('token: wrong public form token is rejected', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ _token: 'wrong' }), services, existing);
  assert.equal(r.code, 'FORM_TOKEN_INVALID');
});

test('contact: missing required fields are rejected server side', () => {
  const { services, existing } = setup();
  const r = handleAttendPost(attend({ email: 'not-an-email', city: '' }), services, existing);
  assert.equal(r.code, 'VALIDATION_FAILED');
  const codes = r.errors.map((e) => e.field + ':' + e.code);
  assert.ok(codes.includes('email:EMAIL_INVALID'));
  assert.ok(codes.includes('city:REQUIRED'));
});
