'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { loadProject, postEvent } = require('../v5-wired/v5-runtime.js');

const wired = path.join(__dirname, '../../apps-script/v5-with-safeguards');

test('tickets remain available after mail and alert fail, and the downloaded bundle opens offline', async () => {
  const rt = loadProject(wired, { props: {
    GKHN_FINGERPRINT_KEY: 'synthetic-test-key',
    TICKET_LIST_BACKFILL_V1: 'done',
    GKHN_TICKET_DOWNLOAD_PILOT: 'true'
  } });
  rt.sandbox.WEBAPP_URL = 'https://tickets.example.test/exec';
  rt.state.mailMode = 'fail';
  const result = rt.sandbox.doPost(postEvent({
    _form: 'attend',
    _token: rt.sandbox.FORM_TOKEN,
    _next: rt.sandbox.FORMS.attend.next,
    _idempotency_key: 'synthetic-rehearsal-01',
    name: 'Test <Passenger>',
    email: 'pilot@example.test',
    city: 'Chicago',
    state: 'IL',
    tickets_vigil: 1,
    tickets_march: 1
  }));
  const tickets = rt.sheet('Ticket List').rows.slice(1);
  assert.equal(tickets.length, 2);
  assert.deepEqual(rt.mails, []);
  assert.match(result.getContent(), /backup email has not been confirmed/);
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox']
  });
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'gkhn-ticket-'));
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.route('https://**/*', (route) => route.abort());
    await page.route('https://tickets.example.test/confirmation', (route) => route.fulfill({
      contentType: 'text/html', body: result.getContent()
    }));
    await page.route('https://pilot.example.test/', (route) => route.fulfill({
      contentType: 'text/html',
      body: '<iframe title="Ticket result" sandbox="allow-scripts allow-same-origin allow-downloads allow-modals" src="https://tickets.example.test/confirmation"></iframe>'
    }));
    await page.goto('https://pilot.example.test/');
    const frame = page.frameLocator('iframe');
    assert.equal(await frame.locator('.ticket svg').count(), 2);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 5000 }),
      frame.getByRole('button', { name: 'Download offline ticket' }).click()
    ]);
    assert.equal(download.suggestedFilename(), 'GKHN-Offline-Tickets.html');
    const parts = [];
    for await (const part of await download.createReadStream()) parts.push(part);
    const saved = Buffer.concat(parts).toString('utf8');
    assert.doesNotMatch(saved, /<script|<img|pilot@example\.test/);
    await page.context().setOffline(true);
    const offline = await page.context().newPage();
    const savedPath = path.join(temp, download.suggestedFilename());
    await download.saveAs(savedPath);
    await offline.goto(pathToFileURL(savedPath).href);
    assert.equal(await offline.locator('.ticket svg').count(), 2);
    assert.equal(await offline.locator('.name').first().textContent(), 'Test <Passenger>');
    assert.deepEqual(await offline.locator('.tnum').allTextContents(), tickets.map((row) => row[0]));
    const out = process.env.GKHN_TEST_TICKET_HTML;
    if (out) await fs.writeFile(out, saved);
    await page.context().setOffline(false);
    await page.setContent(rt.sandbox.doGet({ parameter: { t: tickets[0][0], k: tickets[0][8] } }).getContent());
    assert.equal(await page.getByRole('button', { name: 'Download offline ticket' }).isVisible(), true);
  } finally {
    await browser.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('the offline bus roster counts only riders marked present and accepts late arrivals individually', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox']
  });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.context().setOffline(true);
    await page.goto(pathToFileURL(path.join(__dirname, 'bus-rehearsal.html')).href);
    const code = page.getByLabel('Bus captain’s group code');
    await code.fill('wrong');
    await page.getByRole('button', { name: 'Open roster' }).click();
    assert.equal(await page.getByRole('heading', { name: 'Vigil rehearsal bus' }).isVisible(), false);
    await code.fill('VIGIL-01');
    await page.getByRole('button', { name: 'Open roster' }).click();
    for (const number of ['01', '03', '05']) await page.getByRole('checkbox', { name: 'Test Passenger ' + number }).check();
    await page.getByRole('button', { name: 'Record passengers present' }).click();
    assert.match(await page.locator('#result').textContent(), /^3 of 5/);
    assert.equal(await page.getByRole('button', { name: 'Record passengers present' }).isDisabled(), true);
    await page.getByRole('checkbox', { name: 'Test Passenger 02' }).check();
    await page.getByRole('button', { name: 'Record passengers present' }).click();
    assert.match(await page.locator('#result').textContent(), /^4 of 5/);
    assert.equal(await page.getByRole('checkbox', { name: 'Test Passenger 04' }).isChecked(), false);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    assert.match(await page.locator('#print-list').textContent(), /Test Passenger 04 \| Unmarked/);
  } finally {
    await browser.close();
  }
});
