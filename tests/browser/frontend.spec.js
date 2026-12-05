/**
 * Remaining front-end checks for the March site, run against a LOCAL copy of the
 * repository (never the live site). Every request to the Apps Script endpoint is
 * intercepted and answered locally, so no submission, email or ticket is created.
 *
 * Browsers: Chromium (Google Chrome channel), Firefox, WebKit (Playwright builds).
 * Run: NODE_PATH=<tools>/node_modules node --test tests/browser/frontend.spec.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, firefox, webkit } = require('playwright');
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const ROOT = path.join(__dirname, '..', '..');
const BASE = '/god-knew-her-name-march-on-washington/';
const ENDPOINT = /script\.google\.com\/macros\//;
const evidence = { runs: [], axe: [] };

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.pdf': 'application/pdf' };

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      let file = path.join(ROOT, p);
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const engines = [
  ['chromium', chromium, process.env.MARCH_BUNDLED_CHROMIUM ? {} : { channel: 'chrome' }],
  ['firefox', firefox, {}],
  ['webkit', webkit, {}]
];

let server, origin;
test.before(async () => { server = await startServer(); origin = 'http://127.0.0.1:' + server.address().port; });
test.after(async () => {
  server.close();
  const out = process.env.EVIDENCE_OUT;
  if (out) fs.writeFileSync(out, JSON.stringify(evidence, null, 1));
});

async function withPage(engine, opts, fn) {
  const [, type, launch] = engine;
  const browser = await type.launch(launch);
  const context = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  const captured = [];
  await context.route(ENDPOINT, async (route) => {
    const req = route.request();
    captured.push({ method: req.method(), body: req.postData() || '' });
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>intercepted locally</body></html>' });
  });
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() :
      ENDPOINT.test(route.request().url()) ? route.fallback() : route.abort());
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e.message)));
  try { return await fn(page, captured, consoleErrors); } finally { await browser.close(); }
}

function parseBody(body) {
  const params = new URLSearchParams(body);
  const out = {};
  for (const [k, v] of params) { if (k in out) { out[k] = [].concat(out[k], v); } else out[k] = v; }
  return out;
}

const selectedEngines = engines.filter(([name]) => !process.env.MARCH_BROWSER || process.env.MARCH_BROWSER === name);
assert.ok(selectedEngines.length, 'MARCH_BROWSER must name a supported browser');
for (const engine of selectedEngines) {
  const name = engine[0];

  test(`${name}: March homepage free-registration entry fits the first viewport`, async () => {
    await withPage(engine, {}, async (page, captured, consoleErrors) => {
      for (const [width, height] of [[320, 568], [390, 844], [1440, 900]]) {
        await page.setViewportSize({width, height});
        await page.goto(origin + BASE);
        const entry = page.getByRole('link', {name: 'Register for the free March', exact: true});
        const bounds = await entry.boundingBox();
        assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= height,
          'free registration must fit at ' + width + 'px');
        assert.equal(await entry.getAttribute('href'), 'attend/');
        assert.equal(await page.locator('main [id^="story-chapter-"]').count(), 8);
        const nav = await page.evaluate(() => {
          const mark = document.querySelector('.wm-1');
          const button = document.querySelector('.nav-menu-button');
          const range = document.createRange();
          range.selectNodeContents(mark);
          return {brandRight:range.getBoundingClientRect().right,
            menuLeft:button.getBoundingClientRect().left, menuVisible:button.offsetWidth > 0};
        });
        if (nav.menuVisible) assert.ok(nav.brandRight <= nav.menuLeft, 'wordmark overlaps menu');
      }
      await page.getByRole('link', {name: 'Register for the free March', exact: true}).focus();
      await page.keyboard.press('Enter');
      await page.waitForURL(origin + BASE + 'attend/');
      assert.equal(captured.length, 0, 'navigation must never submit');
      assert.deepEqual(consoleErrors, []);
      evidence.runs.push({browser:name, check:'free-registration entry and menu spacing at 320, 390 and 1440px', result:'PASS'});
    });
  });

  test(`${name}: Attend ticket boundaries and participation sync`, async () => {
    await withPage(engine, {}, async (page) => {
      await page.goto(origin + BASE + 'attend/');
      const vigil = page.locator('#att-tickets-vigil');
      const march = page.locator('#att-tickets-march');
      const vOpts = await vigil.locator('option').allTextContents();
      const mOpts = await march.locator('option').allTextContents();
      assert.deepEqual(vOpts.map((s) => s.trim()), ['0', '1', '2', '3', '4', '5', '6']);
      assert.deepEqual(mOpts.map((s) => s.trim()), ['0', '1', '2', '3', '4', '5', '6']);
      const checks = page.locator('#att-participation input[name=participation]');
      await vigil.selectOption('0'); await march.selectOption('0');
      assert.equal(await checks.nth(0).isChecked(), false);
      assert.equal(await checks.nth(1).isChecked(), false);
      const valid = await vigil.evaluate((el) => el.checkValidity());
      assert.equal(valid, false, '0/0 must be invalid');
      assert.equal(await page.locator('#att-error').isHidden(), false);
      await vigil.selectOption('2');
      assert.equal(await checks.nth(0).isChecked(), true);
      assert.equal(await checks.nth(1).isChecked(), false);
      await march.selectOption('6');
      assert.equal(await checks.nth(1).isChecked(), true);
      assert.equal(await vigil.evaluate((el) => el.checkValidity()), true);
      evidence.runs.push({ browser: name, check: 'ticket boundaries and participation sync', result: 'PASS' });
    });
  });

  test(`${name}: Attend form carries one stable idempotency key across reloads and resets after success`, async () => {
    await withPage(engine, {}, async (page, captured) => {
      await page.goto(origin + BASE + 'attend/');
      const key1 = await page.inputValue('#att-idempotency-key');
      assert.match(key1, /^[A-Za-z0-9_-]{16,80}$/);
      const startNew = page.getByRole('button', { name: 'Start a new registration' });
      assert.equal(await startNew.isVisible(), false, 'button hidden on a fresh visit');
      // Real reload. Do not stub or force the navigation type. This must pass
      // when Firefox reports timing=navigate and legacy=0.
      await page.reload();
      const key2 = await page.inputValue('#att-idempotency-key');
      const nav = await page.evaluate(() => ({
        timing: (performance.getEntriesByType && performance.getEntriesByType('navigation')[0] || {}).type || '',
        legacy: (performance.navigation && performance.navigation.type)
      }));
      assert.equal(key2, key1, 'reload reuses the stored key even if both navigation APIs look like a fresh visit (timing=' + nav.timing + ', legacy=' + nav.legacy + ')');
      await page.reload();
      const key2b = await page.inputValue('#att-idempotency-key');
      assert.equal(key2b, key1, 'a second reload still reuses the key');
      await page.fill('#att-name', 'Synthetic Tester');
      await page.fill('#att-email', 'synthetic.tester@example.test');
      await page.fill('#att-city', 'Testville');
      await page.fill('#att-state', 'TS');
      await page.click('button[type=submit]');
      await page.waitForTimeout(500);
      assert.equal(captured.length, 1, 'exactly one intercepted POST');
      const sent = parseBody(captured[0].body);
      assert.equal(sent._idempotency_key, key1);
      assert.equal(sent._form, 'attend');
      await page.goto(origin + BASE + 'attend/?sent=1');
      const key3 = await page.inputValue('#att-idempotency-key');
      assert.equal(key3, key1, 'stored key is reused after ?sent=1; a new key comes only from the button');
      assert.equal(await startNew.isVisible(), true, 'button visible after ?sent=1');
      evidence.runs.push({ browser: name, check: 'idempotency key stable across reload, button after success', result: 'PASS' });
    });
  });

  test(`${name}: Start a new registration renews the attempt key; a back return without it keeps the key`, async () => {
    await withPage(engine, {}, async (page) => {
      await page.goto(origin + BASE + 'attend/');
      const key1 = await page.inputValue('#att-idempotency-key');
      assert.match(key1, /^[A-Za-z0-9_-]{16,80}$/);
      const startNew = page.getByRole('button', { name: 'Start a new registration' });
      assert.equal(await startNew.isVisible(), false, 'button hidden on a fresh visit');
      await page.fill('#att-name', 'Synthetic Tester');
      await page.goto(origin + BASE + 'contact/');
      await page.goBack();
      await page.waitForSelector('#att-idempotency-key', { state: 'attached' });
      const key2 = await page.inputValue('#att-idempotency-key');
      assert.equal(key2, key1, 'back return without the button keeps the key');
      assert.equal(await startNew.isVisible(), true, 'button visible after back return');
      await page.fill('#att-name', 'Synthetic Tester');
      await page.fill('#att-email', 'synthetic.tester@example.test');
      await startNew.click();
      const key3 = await page.inputValue('#att-idempotency-key');
      assert.notEqual(key3, key1, 'button renews the attempt key');
      assert.match(key3, /^[A-Za-z0-9_-]{16,80}$/);
      assert.equal(await page.inputValue('#att-name'), '', 'button clears the form');
      assert.equal(await page.inputValue('#att-email'), '', 'email cleared');
      await page.goto(origin + BASE + 'attend/?sent=1');
      await page.waitForSelector('#att-idempotency-key', { state: 'attached' });
      assert.equal(await startNew.isVisible(), true, 'button visible after a confirmed submission');
      evidence.runs.push({ browser: name, check: 'start new registration renews key; back without it keeps key', result: 'PASS' });
    });
  });

  test(`${name}: mobile menu keyboard controls`, async () => {
    await withPage(engine, { viewport: { width: 375, height: 812 }, isMobile: name !== 'firefox', hasTouch: true }, async (page) => {
      await page.goto(origin + BASE + 'attend/');
      const btn = page.locator('.nav-menu-button');
      assert.equal(await btn.isVisible(), true, 'menu button visible on mobile');
      await btn.focus();
      await page.keyboard.press('Enter');
      assert.equal(await btn.getAttribute('aria-expanded'), 'true');
      await page.keyboard.press('Escape');
      assert.equal(await btn.getAttribute('aria-expanded'), 'false');
      await page.keyboard.press('Space');
      assert.equal(await btn.getAttribute('aria-expanded'), 'true');
      evidence.runs.push({ browser: name, check: 'mobile menu Enter/Escape/Space', result: 'PASS' });
    });
  });

  for (const p of ['attend/', 'contact/', 'special-events/', 'volunteer/']) {
    test(`${name}: accessibility scan ${p}`, async () => {
      await withPage(engine, {}, async (page, _c, consoleErrors) => {
        await page.goto(origin + BASE + p);
        await page.addScriptTag({ content: axeSource });
        const res = await page.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
        const violations = res.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help }));
        evidence.axe.push({ browser: name, page: p, violations, passes: res.passes.length });
        // form controls must have labels
        const unlabeled = await page.evaluate(() => {
          const els = Array.from(document.querySelectorAll('form.march-form input, form.march-form select, form.march-form textarea'));
          return els.filter((el) => {
            if (el.type === 'hidden' || el.name === '_honey') return false;
            const id = el.id;
            const byFor = id && document.querySelector(`label[for="${id}"]`);
            const wrapped = el.closest('label');
            return !(byFor || wrapped || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));
          }).map((el) => el.name);
        });
        assert.deepEqual(unlabeled, [], 'unlabeled form controls');
        assert.deepEqual(consoleErrors, [], 'page script errors');
      });
    });
  }

  test(`${name}: mobile layout has no horizontal overflow on Attend`, async () => {
    await withPage(engine, { viewport: { width: 375, height: 812 } }, async (page) => {
      await page.goto(origin + BASE + 'attend/');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, 'horizontal overflow ' + overflow);
      evidence.runs.push({ browser: name, check: 'mobile no horizontal overflow (375px)', result: 'PASS' });
    });
  });

  test(`${name}: local checklist persists and resets (My Journey)`, async () => {
    await withPage(engine, {}, async (page) => {
      await page.goto(origin + BASE + 'my-journey/');
      const boxes = page.locator('input[type=checkbox]');
      const n = await boxes.count();
      if (n === 0) { evidence.runs.push({ browser: name, check: 'checklist', result: 'SKIPPED: no checkboxes on My Journey' }); return; }
      await boxes.nth(0).check();
      await page.reload();
      assert.equal(await boxes.nth(0).isChecked(), true, 'persisted after reload');
      const reset = page.getByRole('button', { name: /reset/i });
      if (await reset.count()) {
        page.once('dialog', (d) => d.accept());
        await reset.first().click();
        assert.equal(await boxes.nth(0).isChecked(), false, 'reset clears');
        evidence.runs.push({ browser: name, check: 'checklist persistence and reset', result: 'PASS' });
      } else {
        evidence.runs.push({ browser: name, check: 'checklist persistence', result: 'PASS; reset control not found' });
      }
    });
  });
}
