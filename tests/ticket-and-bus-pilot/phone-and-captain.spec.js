'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { chromium, webkit, devices } = require('playwright');
const { loadProject, postEvent } = require('../v5-wired/v5-runtime.js');

const project = path.join(__dirname, '../../apps-script/v5-with-safeguards');
const publicRoot = path.join(__dirname, '../../god-knew-her-name-march-on-washington');
const view = fs.readFileSync(path.join(project, 'BusCaptainView.html'), 'utf8');
const contentTypes = { '.html': 'text/html', '.css': 'text/css', '.png': 'image/png',
  '.js': 'text/javascript', '.webmanifest': 'application/manifest+json' };
const launch = () => chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const phoneProfiles = {
  android: { profile: devices['Pixel 7'], engine: 'Chromium', launch },
  iphone: { profile: devices['iPhone 13'], engine: 'WebKit', launch: () => webkit.launch() }
};

function pilot() {
  const rt = loadProject(project, { props: {
    GKHN_FINGERPRINT_KEY: 'synthetic-fingerprint-key',
    TICKET_LIST_BACKFILL_V1: 'done',
    GKHN_TICKET_DOWNLOAD_PILOT: 'true',
    GKHN_BUS_CAPTAIN_ENABLED: 'true',
    GKHN_BUS_CAPTAIN_KEY: 'synthetic-test-secret-separate-from-fingerprint'
  } });
  rt.sandbox.WEBAPP_URL = 'https://tickets.example.test/exec';
  return rt;
}

async function server() {
  let disconnected = false;
  const instance = http.createServer((req, res) => {
    if (disconnected) { req.socket.destroy(); return; }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/captain/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(view);
      return;
    }
    const name = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
    if (!/^\/(my-tickets\/[a-z.-]+|assets\/icons\/icon-192\.png|assets\/phoenix-tree\.png)$/.test(name)) {
      res.writeHead(404).end();
      return;
    }
    const file = path.join(publicRoot, name);
    res.setHeader('Content-Type', contentTypes[path.extname(file)]);
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => instance.listen(0, '127.0.0.1', resolve));
  return { base: 'http://127.0.0.1:' + instance.address().port,
    setDisconnected: (value) => { disconnected = value; }, close: () => instance.close() };
}

async function testPhoneTickets({ profile, engine, launch: launchPhone }, t) {
  const rt = pilot();
  rt.state.mailMode = 'fail';
  const browser = await launchPhone();
  const site = await server();
  try {
    t.diagnostic(engine + " " + browser.version() + " using " + profile.userAgent);
    rt.sandbox.SITE_BASE = site.base + '/';
    const result = rt.sandbox.doPost(postEvent({
      _form: 'attend', _token: rt.sandbox.FORM_TOKEN, _next: rt.sandbox.FORMS.attend.next,
      name: 'Synthetic Guest', email: 'offline@example.test', city: 'Chicago', state: 'IL',
      tickets_vigil: 6, tickets_march: 6, _idempotency_key: 'phone-offline-test-000001'
    })).getContent();
    const target = /href="([^"]+)" target="_top" rel="noreferrer">Save in My Tickets/.exec(result)[1];
    assert.doesNotMatch(target, /Synthetic|example\.test|Chicago/);
    assert.equal(rt.mails.length, 0);
    const context = await browser.newContext(profile);
    const page = await context.newPage();
    await page.goto(target);
    assert.equal(await page.locator('link[rel="manifest"]').count(), 0);
    assert.equal(await page.getByText('Add to your home screen').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.equal(new URL(page.url()).hash, '');
    await page.getByRole('button', { name: 'Save on this phone' }).click();
    await page.getByText('This page is ready to open offline.').waitFor();
    assert.equal(await page.locator('article svg').count(), 12);
    const [exported] = await Promise.all([
      page.waitForEvent('download'),
      (async () => {
        await page.getByText('Import or export tickets').click();
        await page.getByRole('button', { name: 'Export saved tickets' }).click();
      })()
    ]);
    const data = fs.readFileSync(await exported.path());
    assert.doesNotMatch(data.toString(), /Synthetic|example\.test|Chicago/);
    // Drop the origin connection rather than rely on a simulated device flag.
    // A new tab can only read the ticket page and artwork from offline storage.
    site.setDisconnected(true);
    await assert.rejects(fetch(site.base + '/my-tickets/'));
    const reopened = await context.newPage();
    await reopened.goto(site.base + '/my-tickets/');
    assert.equal(await reopened.locator('article svg').count(), 12);
    assert.equal(await reopened.getByRole('heading', { name: 'Prayer Vigil' }).count(), 6);
    assert.equal(await reopened.getByRole('heading', { name: 'March and Rally' }).count(), 6);
    assert.equal(await reopened.locator('.ticket-ribbon').first().textContent(), 'Free Ticket');
    assert.equal(await reopened.locator('.ticket-art img').first().evaluate((image) => image.decode().then(() => image.naturalWidth > 0)), true);
    assert.equal(await reopened.getByText('10:00 AM to 3:00 PM ET', { exact: true }).count(), 6);
    await reopened.emulateMedia({ media: 'print' });
    assert.equal(await reopened.getByRole('button', { name: 'Print / Save as PDF' }).isVisible(), false);
    assert.equal(await reopened.locator('article svg').first().isVisible(), true);
    await reopened.emulateMedia({ media: 'screen' });
    assert.equal(await reopened.evaluate(async () => {
      const cache = await caches.open('gkhn-ticket-app-v2');
      return (await cache.keys()).some((request) => request.url.includes('#save=') || request.url.includes('confirmation'));
    }), false);
    const firstCode = await reopened.locator('article svg').first().getAttribute('aria-label');
    assert.match(firstCode, /GKHN-\d+/);
    const initial = rt.sheet('Ticket List').rows[1];
    const expectedQr = rt.sandbox.claimUrlFor({ number: initial[0], key: initial[8] });
    if (process.env.GKHN_VERIFY_RENDERED_QR === 'true') {
      const jsQR = require('jsqr');
      const { PNG } = require('pngjs');
      const bytes = await reopened.locator('article svg').first().screenshot();
      const pixels = PNG.sync.read(bytes);
      const decoded = jsQR(Uint8ClampedArray.from(pixels.data), pixels.width, pixels.height);
      assert.equal(decoded?.data, expectedQr, 'the saved offline QR must decode to the original ticket');
    }
    await reopened.getByRole('button', { name: /Remove GKHN-/ }).first().click();
    assert.equal(await reopened.locator('article svg').count(), 11);

    site.setDisconnected(false);
    const isolated = await browser.newContext();
    const imported = await isolated.newPage();
    await imported.goto(site.base + '/my-tickets/');
    assert.equal(await imported.locator('article').count(), 0);
    await imported.getByText('Import or export tickets').click();
    await imported.getByLabel('Import ticket file').setInputFiles({
      name: 'My-Tickets.gkhn', mimeType: 'application/json', buffer: data
    });
    await imported.getByText('Tickets saved on this device.').waitFor();
    assert.equal(await imported.locator('article svg').count(), 12);
    await imported.getByLabel('Import ticket file').setInputFiles({
      name: 'Invalid.gkhn', mimeType: 'application/json', buffer: Buffer.from('[["GKHN-000001","march",21,"bad"]]'),
    });
    await imported.getByText('This ticket file could not be imported.').waitFor();
    assert.equal(await imported.locator('article svg').count(), 12);
    await isolated.close();
  } finally { await browser.close(); site.close(); }
}

for (const target of (process.env.GKHN_PHONE_PROFILES || 'android').split(',')) {
  if (!Object.hasOwn(phoneProfiles, target)) throw new Error('Unknown phone profile: ' + target);
  test(target + ': registration saves all 12 original-design website tickets offline without email or an app install',
    (t) => testPhoneTickets(phoneProfiles[target], t));
}

test('captain permissions, simultaneous edits, persistence, late arrivals and revocation', () => {
  const { sandbox: s, sheet, props, lock } = pilot();
  assert.equal(s.gkhnBusCaptainOpen('bad').ok, false);
  assert.throws(() => s.gkhnProvisionBus_('VIGIL-01', 1, ['A', 'B']), /capacity/);
  const first = s.gkhnProvisionBus_('VIGIL-01', 5, ['Rider A', 'Rider B', 'Rider C']);
  const other = s.gkhnProvisionBus_('VIGIL-02', 2, ['Other Rider']);
  assert.doesNotMatch(JSON.stringify(sheet('Bus Captain Check-in').rows), new RegExp(first.code));
  assert.equal(s.gkhnBusCaptainOpen(other.code).riders.length, 1);
  assert.deepEqual(Array.from(s.gkhnBusCaptainOpen(first.code).riders, (rider) => rider.name), ['Rider A', 'Rider B', 'Rider C']);
  assert.equal(s.gkhnBusCaptainSave(first.code, 0, ['4']).ok, false);
  assert.equal(s.gkhnBusCaptainSave(first.code, 0, ['1', '1']).ok, false);
  assert.equal(lock.tryLock(1), true);
  assert.equal(s.gkhnBusCaptainSave(first.code, 0, ['1']).ok, false);
  lock.releaseLock();
  assert.equal(s.gkhnBusCaptainSave(first.code, 0, ['1', '3']).version, 1);
  assert.equal(s.gkhnBusCaptainSave(first.code, 0, ['2']).conflict, true);
  const latest = s.gkhnBusCaptainOpen(first.code);
  assert.deepEqual(Array.from(latest.riders, (rider) => rider.present), [true, false, true]);
  assert.equal(s.gkhnBusCaptainSave(first.code, 1, ['1', '2', '3']).version, 2);
  assert.equal(s.gkhnBusCaptainSave(first.code, 2, ['1', '2', '3']).version, 2);
  assert.equal(s.gkhnBusCaptainSave(first.code, 2, ['1', '2']).version, 3);
  assert.equal(sheet('Ticket List'), null);
  assert.equal(s.gkhnRevokeBus_('VIGIL-01').ok, true);
  assert.equal(s.gkhnBusCaptainOpen(first.code).ok, false);
  props.delete('GKHN_BUS_CAPTAIN_ENABLED');
  assert.equal(s.gkhnBusCaptainOpen(other.code).ok, false);
});

test('captain UI reopens a persisted server roster and only counts selected riders', async () => {
  const { sandbox: s } = pilot();
  const bus = s.gkhnProvisionBus_('VIGIL-01', 5, ['Rider A', 'Rider B', 'Rider C', 'Rider D', 'Rider E']);
  const browser = await launch();
  const site = await server();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.exposeFunction('captainOpen', (code) => s.gkhnBusCaptainOpen(code));
    await page.exposeFunction('captainSave', (code, version, ids) => s.gkhnBusCaptainSave(code, version, ids));
    await page.addInitScript(() => {
      let ok, fail;
      const run = {
        withSuccessHandler(handler) { ok = handler; return run; },
        withFailureHandler(handler) { fail = handler; return run; },
        gkhnBusCaptainOpen(code) { window.captainOpen(code).then(ok, fail); },
        gkhnBusCaptainSave(code, version, ids) { window.captainSave(code, version, ids).then(ok, fail); }
      };
      window.google = { script: { run } };
    });
    await page.goto(site.base + '/captain/');
    async function open() {
      await page.getByLabel('Private captain code').fill(bus.code);
      await page.getByRole('button', { name: 'Open roster' }).click();
      await page.getByRole('heading', { name: 'VIGIL-01' }).waitFor();
    }
    await open();
    for (const name of ['Rider A', 'Rider C', 'Rider E']) await page.getByRole('checkbox', { name }).check();
    await page.getByRole('button', { name: 'Save arrivals' }).click();
    await page.getByText('3 present of 5', { exact: false }).waitFor();
    await page.reload();
    await open();
    await page.getByText('3 present of 5', { exact: false }).waitFor();
    await page.getByRole('checkbox', { name: 'Rider B' }).check();
    await page.getByRole('button', { name: 'Save arrivals' }).click();
    await page.getByText('4 present of 5', { exact: false }).waitFor();
    assert.equal(await page.getByRole('checkbox', { name: 'Rider D' }).isChecked(), false);
    await page.getByRole('button', { name: 'Close roster' }).click();
    assert.equal(await page.getByText('Rider A').count(), 0);
  } finally { await browser.close(); site.close(); }
});
