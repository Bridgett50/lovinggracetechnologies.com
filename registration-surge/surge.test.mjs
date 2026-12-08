import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { Miniflare, Response } = require('miniflare');
const root = new URL('./', import.meta.url);
const origin = 'https://registration.example.test';
const challengeHost = 'https://challenges.cloudflare.com';
const appUrl = 'https://lovinggracetechnologies.com/god-knew-her-name-march-on-washington/my-tickets/';

async function setup(t, caps = [1400, 1400], seeded = [10, 20], open = 'true') {
  const mf = new Miniflare({
    modules: true,
    scriptPath: fileURLToPath(new URL('worker.mjs', root)),
    compatibilityDate: '2026-07-30',
    d1Databases: ['DB'],
    bindings: { REGISTRATION_OPEN: open, TURNSTILE_SECRET: 'test', TURNSTILE_SITE_KEY: 'test', APP_URL: appUrl },
    outboundService: async (request) => {
      assert.equal(request.url, challengeHost + '/turnstile/v0/siteverify');
      const data = new URLSearchParams(await request.text());
      return Response.json({ success: data.get('response') === 'valid',
        hostname: 'registration.example.test', action: 'gkhn-registration' });
    },
    assets: { directory: fileURLToPath(new URL('assets/', root)), binding: 'ASSETS', routerConfig: { invoke_user_worker_ahead_of_assets: true, has_user_worker: true } }
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB');
  // D1 batch applies complete SQL statements including the trigger body.
  const statements = readFileSync(new URL('migrations/0001_registration.sql', root), 'utf8')
    .split(/;(?=\n\n|\n?$)/).map((sql) => sql.trim()).filter(Boolean);
  await db.batch(statements.map((sql) => db.prepare(sql)));
  await db.batch(['vigil', 'march'].map((event, index) => db.prepare('INSERT INTO inventory VALUES (?, ?, ?)')
    .bind(event, caps[index], seeded[index])));
  return {
    db, mf,
    send: (input, requestOrigin = origin) => mf.dispatchFetch(origin + '/api/register', {
      method: 'POST', headers: { origin: requestOrigin, 'Content-Type': 'application/json' }, body: JSON.stringify(input)
    }),
    get: (url) => mf.dispatchFetch(url.startsWith('https:') ? url : origin + url)
  };
}

function applicant(index, changes = {}) {
  return { attempt: randomUUID(), name: 'Synthetic Guest ' + index, email: `guest-${index}@example.test`,
    city: 'Chicago', state: 'IL', bus: 'Test bus', vigil: 1, march: 0, challenge: 'valid', ...changes };
}

async function totals(db) {
  return Object.fromEntries((await db.prepare('SELECT event, issued FROM inventory').all()).results
    .map(({ event, issued }) => [event, issued]));
}

test('2,000 registrations in twenty bursts of 100, seeded legacy counts and bounded indexed lookups', async (t) => {
  const { send, db } = await setup(t);
  const tickets = new Set();
  const start = performance.now();
  for (let wave = 0; wave < 20; wave++) {
    const results = await Promise.all(Array.from({ length: 100 }, async (_, i) => {
      const index = wave * 100 + i;
      const input = applicant(index, index % 2 ? { vigil: 0, march: 1 } : {});
      const response = await send(input);
      return { status: response.status, body: await response.json() };
    }));
    for (const { status, body } of results) {
      assert.equal(status, 201, JSON.stringify(body));
      tickets.add(body.tickets[0].number);
    }
  }
  assert.equal(tickets.size, 2000);
  assert.deepEqual(await totals(db), { vigil: 1010, march: 1020 });

  for (const query of [
    "SELECT id, fingerprint FROM registrations WHERE attempt = 'synthetic'",
    'SELECT id, claim FROM registrations WHERE id = 100',
    "SELECT 1 FROM registrations WHERE email = 'guest-1@example.test' AND created >= 1 LIMIT 10"
  ]) {
    const plan = await db.prepare('EXPLAIN QUERY PLAN ' + query).all();
    assert.match(plan.results[0].detail, /SEARCH registrations USING/);
  }
  t.diagnostic(`2,000 issued, 2,000 unique, 0 refused, no mail calls. Local elapsed ${Math.round(performance.now() - start)} ms, not hosted capacity.`);
});

test('last-seat contention, parallel retries, tampered QR, and per-email protection', async (t) => {
  const { send, get, db } = await setup(t, [8, 15], [2, 3]);
  const original = applicant('duplicate', { vigil: 1, march: 1 });
  const duplicates = await Promise.all(Array.from({ length: 25 }, async () => {
    const res = await send(original);
    return { status: res.status, body: await res.json() };
  }));
  assert.equal(duplicates.filter((entry) => entry.status === 201).length, 1);
  assert.equal(duplicates.filter((entry) => entry.status === 200).length, 24);
  for (const { body } of duplicates) assert.deepEqual(body.tickets, duplicates[0].body.tickets);
  const [first, second] = duplicates[0].body.tickets;
  const forged = new URL(first.claim);
  forged.pathname = forged.pathname.replace('/1/1/', '/1/2/');
  assert.equal((await get(forged.href)).status, 404);
  assert.equal((await get(second.claim)).status, 200);
  const claim = await get(first.claim);
  assert.equal(claim.status, 200);
  assert.match(await claim.text(), new RegExp(first.number));
  assert.equal(claim.headers.get('cache-control'), 'no-store');
  assert.equal((await send({ ...original, vigil: 2 })).status, 409);
  assert.equal((await send({ ...original, challenge: '' })).status, 200);

  const outcomes = await Promise.all(Array.from({ length: 120 }, async (_, i) => {
    const res = await send(applicant(i, { vigil: 1, march: 1 }));
    await res.text();
    return res.status;
  }));
  assert.equal(outcomes.filter((status) => status === 201).length, 5);
  assert.equal(outcomes.filter((status) => status === 409).length, 115);
  assert.deepEqual(await totals(db), { vigil: 8, march: 9 });
  const recipient = { vigil: 0, march: 1, email: 'repeat@example.test' };
  for (let i = 0; i < 6; i++) assert.equal((await send(applicant(i, recipient))).status, 201);
  assert.deepEqual(await totals(db), { vigil: 8, march: 15 });

  await db.prepare("UPDATE inventory SET capacity = 100 WHERE event = 'march'").run();
  for (let i = 6; i < 10; i++) assert.equal((await send(applicant(i, recipient))).status, 201);
  assert.equal((await send(applicant(11, recipient))).status, 429);
  t.diagnostic('25 concurrent same-key requests issued one registration. 120 concurrent last-seat attempts issued five orders and refused 115. Zero oversell.');
});

test('write failure rolls back, requests can retry, invalid requests write nothing, and missing inventory stays closed', async (t) => {
  const { send, db } = await setup(t);
  assert.equal((await send(applicant(0), 'https://wrong.example.test')).status, 403);
  assert.equal((await send(applicant(0, { challenge: 'bad' }))).status, 400);
  assert.equal((await send(applicant(0, { vigil: 7 }))).status, 400);
  assert.equal((await send(applicant(0, { name: 'X'.repeat(5000) }))).status, 413);
  await db.prepare("CREATE TRIGGER simulated_failure BEFORE UPDATE ON inventory WHEN NEW.event = 'march' BEGIN SELECT RAISE(ABORT, 'synthetic'); END").run();
  const attempt = applicant('rollback', { vigil: 1, march: 1 });
  assert.equal((await send(attempt)).status, 503);
  assert.deepEqual(await totals(db), { vigil: 10, march: 20 });
  assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM registrations').first()).count, 0);
  await db.prepare('DROP TRIGGER simulated_failure').run();
  assert.equal((await send(attempt)).status, 201);
  assert.deepEqual(await totals(db), { vigil: 11, march: 21 });
  await db.prepare("DELETE FROM inventory WHERE event = 'march'").run();
  assert.equal((await send(applicant('uninitialized'))).status, 503);
});

test('closed deployment refuses new registration and the static form does not open itself', async (t) => {
  const { send, get } = await setup(t, [100, 100], [0, 0], 'false');
  const closed = await send(applicant('closed')); assert.equal(closed.status, 503, await closed.text());
  assert.equal((await (await get('/api/config')).json()).open, false);
  assert.match(await (await get('/')).text(), /<form id="form" hidden>/);
});

test('mobile-width browser registers, displays two tickets, and opens the existing My Tickets app', async (t) => {
  const { chromium } = require('playwright');
  const { mf } = await setup(t);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true });
  const mockWidget = `window.turnstile = {
    render(element, options) { options.callback("valid"); return "test"; },
    reset() {}
  };`;
  await page.route(challengeHost + '/turnstile/v0/api.js?render=explicit',
    (route) => route.fulfill({ contentType: 'text/javascript', body: mockWidget }));
  await page.route(origin + '/**', async (route) => {
    const browserRequest = route.request();
    const response = await mf.dispatchFetch(browserRequest.url(), { method: browserRequest.method(),
      headers: await browserRequest.allHeaders(), body: browserRequest.postDataBuffer() || undefined });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()) });
  });
  const siteRoot = new URL('../god-knew-her-name-march-on-washington/', root);
  const campaign = new URL(appUrl);
  await page.route(campaign.origin + '/**', async (route) => {
    const url = new URL(route.request().url());
    const relative = url.pathname.replace('/god-knew-her-name-march-on-washington/', '');
    const path = relative === 'my-tickets/' ? 'my-tickets/index.html' : relative;
    const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', png: 'image/png', webmanifest: 'application/manifest+json' };
    await route.fulfill({ contentType: types[path.split('.').at(-1)], body: readFileSync(new URL(path, siteRoot)) });
  });

  await page.goto(origin);
  for (const [label, value] of Object.entries({
    'Full name': 'Synthetic Test', Email: 'browser@example.test', City: 'Chicago', 'State or region': 'IL'
  })) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByLabel('Prayer Vigil').selectOption('1');
  await page.getByLabel('March and Rally').selectOption('1');
  await page.getByRole('button', { name: 'Register', exact: true }).click();
  await page.getByRole('heading', { name: 'Your tickets are ready' }).waitFor();
  assert.equal(await page.getByRole('img', { name: /Ticket QR/ }).count(), 2);
  await page.getByRole('link', { name: 'Save in My Tickets' }).click();
  await page.getByRole('button', { name: 'Save on this phone' }).click();
  assert.equal(await page.getByRole('img', { name: /Ticket QR/ }).count(), 2);
  assert.equal(new URL(page.url()).hash, '');
});
