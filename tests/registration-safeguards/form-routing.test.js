/**
 * Form routing checks against the site source (no submission is sent anywhere).
 * Confirms each of the 20 March forms posts to the single Apps Script endpoint
 * and returns to its own page, and that only the Attend form carries the free
 * ticket quantity fields.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const contracts = require('../../apps-script/registration-safeguards/FormContracts.gs');

const SITE = path.join(__dirname, '..', '..', 'god-knew-her-name-march-on-washington');
const ENDPOINT_HOST = 'https://script.google.com/macros/s/';
const SITE_BASE = 'https://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/';

function formsOnPage(page) {
  const html = fs.readFileSync(path.join(SITE, page), 'utf8');
  const out = [];
  const re = /<form\b[^>]*class="[^"]*march-form[^"]*"[^>]*>([\s\S]*?)<\/form>/g;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0].slice(0, m[0].indexOf('>') + 1);
    const id = /name="_form" value="([^"]+)"/.exec(m[0]);
    const action = /action="([^"]+)"/.exec(tag);
    const method = /method="([^"]+)"/.exec(tag);
    const next = /name="_next" value="([^"]+)"/.exec(m[0]);
    const names = [];
    const fre = /<(input|select|textarea)\b([^>]*)>/g;
    let f;
    while ((f = fre.exec(m[1]))) {
      const n = /name="([^"]+)"/.exec(f[2]);
      if (n && !n[1].startsWith('_') && !names.includes(n[1])) names.push(n[1]);
    }
    out.push({ id: id && id[1], action: action && action[1], method: method && method[1], next: next && next[1], fields: names });
  }
  return out;
}

test('routing: the contract lists 20 forms', () => {
  assert.equal(Object.keys(contracts).length, 20);
});

for (const [id, c] of Object.entries(contracts)) {
  test(`routing: ${id} posts to the Apps Script endpoint and returns to its own page`, () => {
    const forms = formsOnPage(c.page).filter((f) => f.id === id);
    assert.equal(forms.length, 1, `form ${id} on ${c.page}`);
    const f = forms[0];
    assert.ok(f.action.startsWith(ENDPOINT_HOST) && f.action.endsWith('/exec'));
    assert.equal((f.method || '').toLowerCase(), 'post');
    assert.ok(f.next && f.next.startsWith(SITE_BASE), 'return address on the March site');
    const dir = path.posix.dirname(c.page);
    const expectedPrefix = dir === '.' ? SITE_BASE : SITE_BASE + dir + '/';
    assert.ok(f.next.startsWith(expectedPrefix), `${f.next} vs ${expectedPrefix}`);
    assert.deepEqual(f.fields.sort(), Object.keys(c.fields).sort());
  });
}

test('routing: only Attend carries free ticket quantities; Special Events is a separate paid request', () => {
  const withQty = Object.entries(contracts).filter(([, c]) => 'tickets_vigil' in c.fields || 'tickets_march' in c.fields).map(([id]) => id);
  assert.deepEqual(withQty, ['attend']);
  assert.ok('special_event_tickets' in contracts.special_events.fields);
  assert.ok(!('tickets_vigil' in contracts.special_events.fields));
});
