'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { loadProject, postEvent } = require('../v5-wired/v5-runtime.js');

const project = path.join(__dirname, '../../apps-script/v5-with-safeguards');
function rehearsal() {
  const rt = loadProject(project, { props: {
    GKHN_FINGERPRINT_KEY: 'synthetic-fingerprint-key',
    TICKET_LIST_BACKFILL_V1: 'done',
    GKHN_TICKET_DOWNLOAD_PILOT: 'true',
    GKHN_BUS_CAPTAIN_ENABLED: 'true',
    GKHN_BUS_CAPTAIN_KEY: 'synthetic-bus-key-separate-from-fingerprint'
  } });
  rt.state.quota = 0;
  rt.sandbox.WEBAPP_URL = 'https://tickets.example.test/exec';
  return rt;
}
function input(rt, index, form = 'attend') {
  return postEvent({
    _form: form, _token: rt.sandbox.FORM_TOKEN, _next: rt.sandbox.FORMS[form].next,
    name: 'Synthetic ' + index, email: 'synthetic-' + index + '@example.test', city: 'Chicago', state: 'IL',
    tickets_vigil: 1, tickets_march: 0, _idempotency_key: 'surge-attempt-' + String(index).padStart(6, '0')
  });
}
function sheetRows(rt, name) { return rt.sheet(name)?.rows.slice(1) || []; }

test('120 distinct valid submissions hit the shared rate threshold without issuing tickets for rejected attempts', (t) => {
  const rt = rehearsal();
  for (let i = 1; i <= 120; i++) {
    const response = rt.sandbox.doPost(input(rt, i)).getContent();
    if (i <= 60) assert.match(response, /Your free ticket is ready/);
    else assert.doesNotMatch(response, /Your free ticket is ready|Download offline ticket/);
  }
  const tickets = sheetRows(rt, 'Ticket List');
  assert.equal(tickets.length, 60);
  assert.equal(new Set(tickets.map((row) => row[0])).size, 60);
  assert.equal(sheetRows(rt, 'Submissions').length, 60);
  assert.equal(rt.mails.length, 0);
  assert.equal(rt.sandbox.RATE_TOTAL_PER_HOUR, 60);
  t.diagnostic('120 serial attempts within one modeled burst: 60 issued, 60 refused, 0 duplicate ticket numbers. Mail quota forced to zero.');
});

test('registration and bus saves fail closed while the shared lock is held and work after it clears', () => {
  const rt = rehearsal();
  const bus = rt.sandbox.gkhnProvisionBus_('VIGIL-01', 5, ['Test Rider 1', 'Test Rider 2']);
  assert.equal(rt.lock.tryLock(1), true);
  const registration = rt.sandbox.doPost(input(rt, 1)).getContent();
  assert.doesNotMatch(registration, /Your free ticket is ready/);
  assert.equal(sheetRows(rt, 'Ticket List').length, 0);
  assert.equal(rt.sandbox.gkhnBusCaptainSave(bus.code, 0, ['1']).ok, false);
  rt.lock.releaseLock();
  assert.match(rt.sandbox.doPost(input(rt, 1)).getContent(), /Your free ticket is ready/);
  assert.equal(rt.sandbox.gkhnBusCaptainSave(bus.code, 0, ['1']).riders[0].present, true);
  assert.equal(rt.sandbox.gkhnBusCaptainSave(bus.code, 0, ['2']).conflict, true);
  assert.equal(sheetRows(rt, 'Ticket List').length, 1);
});

test('the current path scans the whole seeded Ticket List several times for one registration and one claim', (t) => {
  for (const size of [1000, 10000, 50000]) {
    const rt = rehearsal();
    const sheet = rt.sandbox.ticketListSheet();
    // Realistic width. Unique fake credentials and one issued event per row.
    for (let id = 1; id <= size; id++) {
      sheet.appendRow([rt.sandbox.formatTicketNumber(id), 'Synthetic', 'Chicago', 'IL',
        'seed@example.test', '', '☐', 'seed-' + id, String(id).padStart(64, '0'), rt.sandbox.EVENT_VIGIL]);
    }
    let rows = 0;
    const read = rt.sandbox.readTicketListRows;
    rt.sandbox.readTicketListRows = (sh) => {
      const result = read(sh);
      rows += result.length;
      return result;
    };
    assert.match(rt.sandbox.doPost(input(rt, 1)).getContent(), /Your free ticket is ready/);
    const issueRows = rows;
    const ticket = sheetRows(rt, 'Ticket List').at(-1);
    const response = rt.sandbox.doGet({ parameter: { t: ticket[0], k: ticket[8] } }).getContent();
    assert.match(response, /Registration record/);
    const claimRows = rows - issueRows;
    assert.ok(issueRows >= 2 * size);
    assert.equal(claimRows, size + 1);
    t.diagnostic(`Seeded ${size} rows. Registration read ${issueRows} Ticket List rows. A single valid claim read ${claimRows}.`);
  }
});
