import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import scroll, { SHARD_COUNT, shardIndex } from './scroll/worker.mjs';
import paid from './paid/worker.mjs';
import { createTestLinks } from './paid/setup-test-links.mjs';
import { freeConfig } from './scroll/generate-free-config.mjs';

const origin = 'https://gkhn-private.example.workers.dev';
const schema = readFileSync(new URL('./scroll/0001_scroll.sql', import.meta.url), 'utf8');
const example = {
  fireside: { cents: 1000, capacity: 50, venue: 'Synthetic Hall A', priceId: 'price_Fireside' },
  ball: { cents: 2000, capacity: 40, venue: 'Synthetic Hall B', priceId: 'price_Ball' },
  brunch: { cents: 3000, capacity: 30, venue: 'Synthetic Hall C', priceId: 'price_Brunch' }
};

function dbBinding(db) {
  return {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: () => db.prepare(sql).get(...args),
          execute: () => ({ results: db.prepare(sql).all(...args) })
        };
      } };
    },
    batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map((statement) => statement.execute());
        db.exec('COMMIT');
        return results;
      } catch (err) { db.exec('ROLLBACK'); throw err; }
    }
  };
}

test('one million synthetic entries are retained in 16 independent stores and retries remain idempotent', async (t) => {
  const shards = Array.from({ length: SHARD_COUNT }, () => {
    const db = new DatabaseSync(':memory:');
    db.exec(schema);
    return db;
  });
  t.after(() => shards.forEach((db) => db.close()));
  const env = { SCROLL_DATABASE_COUNT: '16', SCROLL_OPEN: 'true', TURNSTILE_SECRET: 'synthetic', TURNSTILE_SITE_KEY: 'synthetic' };
  for (const [index, db] of shards.entries()) {
    env['SCROLL_' + index] = dbBinding(db);
    const insert = db.prepare('INSERT INTO scroll_entries VALUES (?, ?, ?)');
    db.exec('BEGIN');
    for (let i = 0; i < 62500; i++) insert.run(index.toString(16) + i.toString(16).padStart(8, '0'), 'Synthetic', 1);
    db.exec('COMMIT');
  }
  assert.equal(shards.reduce((n, db) => n + db.prepare('SELECT COUNT(*) AS n FROM scroll_entries').get().n, 0), 1000000);
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    return Response.json({ success: request.body.get('response') === 'valid', action: 'gkhn-scroll', hostname: 'gkhn-private.example.workers.dev' });
  });
  function submit(body, headers = { origin }) {
    return scroll.fetch(new Request(origin + '/api/scroll', { method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }), env);
  }
  const entry = { name: 'Synthetic Guest', attempt: randomUUID(), challenge: 'valid' };
  const duplicate = await Promise.all(Array.from({ length: 25 }, () => submit(entry)));
  assert.equal(duplicate.filter((res) => res.status === 201).length, 1);
  assert.equal(duplicate.filter((res) => res.status === 200).length, 24);
  assert.equal((await submit({ ...entry, name: 'Changed' })).status, 409);
  assert.equal((await submit({ ...entry, attempt: randomUUID(), challenge: 'invalid' })).status, 400);
  assert.equal((await submit(entry, { origin: 'https://other.example.test' })).status, 403);
  const burst = await Promise.all(Array.from({ length: 1600 }, () => submit({ ...entry, attempt: randomUUID() })));
  assert.equal(burst.filter((res) => res.status === 201).length, 1600);
  const total = shards.reduce((n, db) => n + db.prepare('SELECT COUNT(*) AS n FROM scroll_entries').get().n, 0);
  assert.equal(total, 1001601);
  assert.equal((await scroll.fetch(new Request(origin + '/api/scroll', { method:'POST' }), {})).status, 503);
  assert.equal((await scroll.fetch(new Request(origin + '/api/register', { method:'POST' }), env)).status, 404);
  t.diagnostic('Seeded 1,000,000 rows across 16 local SQLite stores and added a synthetic burst of 1,600 without touching ticket inventory.');
});

test('the free launch profile fits eight databases, keeps all logical shards, and closes if one binding is missing', async (t) => {
  const ids = Array.from({ length: 8 }, () => randomUUID());
  const config = freeConfig(ids, 'gkhn-scroll-free-staging');
  assert.equal((config.match(/\[\[d1_databases\]\]/g) || []).length, 8);
  assert.match(config, /SCROLL_OPEN = "false"/);
  assert.match(config, /SCROLL_DATABASE_COUNT = "8"/);
  assert.throws(() => freeConfig([...ids.slice(1), ids[1]]), /distinct/);
  assert.throws(() => freeConfig(Array.from({ length: 16 }, () => randomUUID())), /1, 2, 4 or 8/);

  const env = { SCROLL_DATABASE_COUNT: '8', SCROLL_OPEN: 'true',
    TURNSTILE_SECRET: 'synthetic', TURNSTILE_SITE_KEY: 'synthetic' };
  const dbs = Array.from({ length: 8 }, (_, index) => {
    const db = new DatabaseSync(':memory:');
    db.exec(schema);
    env['SCROLL_' + index] = dbBinding(db);
    return db;
  });
  t.after(() => dbs.forEach((db) => db.close()));
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    success: true, action: 'gkhn-scroll', hostname: 'gkhn-private.example.workers.dev'
  }));
  const post = (attempt) => scroll.fetch(new Request(origin + '/api/scroll', { method: 'POST',
    headers: { origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ attempt, name: 'Synthetic', challenge: 'valid' }) }), env);
  for (let logical = 0; logical < 16; logical++) {
    const attempt = logical.toString(16) + randomUUID().slice(1);
    assert.equal(shardIndex(attempt, 8), logical % 8);
    assert.equal((await post(attempt)).status, 201);
    assert.equal((await post(attempt)).status, 200);
  }
  for (const db of dbs) assert.equal(db.prepare('SELECT COUNT(*) AS n FROM scroll_entries').get().n, 2);
  delete env.SCROLL_7;
  const state = await scroll.fetch(new Request(origin + '/api/config'), env);
  assert.equal((await state.json()).open, false);
  assert.equal((await post(randomUUID())).status, 503);
});

test('paid setup rejects live keys and creates three capped, fixed-quantity, test-only links', async () => {
  const calls = [];
  const links = [];
  const fetcher = async (url, options) => {
    calls.push({ url, options });
    const index = Object.values(example).findIndex((item) => url.endsWith('/' + item.priceId));
    if (options.method === 'GET') {
      if (url.includes('/payment_links?')) return Response.json({ data: links, has_more: false });
      const item = Object.values(example)[index];
      return Response.json({ id: item.priceId, active: true, livemode: false, currency: 'usd', unit_amount: item.cents, type: 'one_time' });
    }
    const suffix = options.body.get('metadata[gkhn_event]');
    const link = { id: 'plink_' + suffix, url: 'https://buy.stripe.com/test_' + suffix, livemode: false, active: true,
      metadata: { gkhn_campaign: options.body.get('metadata[gkhn_campaign]'), gkhn_event: suffix,
        gkhn_configuration: options.body.get('metadata[gkhn_configuration]') },
      restrictions: { completed_sessions: { limit: Number(options.body.get('restrictions[completed_sessions][limit]')) } } };
    links.push(link);
    return Response.json(link);
  };
  await assert.rejects(createTestLinks({ secret: 'sk_live_fake', settings: example, origin, fetcher }), /test secret/);
  assert.equal(calls.length, 0);
  const result = await createTestLinks({ secret: 'sk_test_fake', settings: example, origin, fetcher });
  assert.deepEqual(Object.keys(result), ['fireside', 'ball', 'brunch']);
  assert.deepEqual(calls.slice(0, 3).map((call) => call.options.method), ['GET', 'GET', 'GET']);
  for (const { options } of calls.filter((call) => call.options.method === 'POST')) {
    const id = options.body.get('metadata[gkhn_event]');
    assert.equal(options.body.get('line_items[0][quantity]'), '1');
    assert.equal(options.body.get('restrictions[completed_sessions][limit]'), String(example[id].capacity));
    assert.equal(options.body.get('after_completion[redirect][url]'), origin + '/receipt?session_id={CHECKOUT_SESSION_ID}');
    assert.match(options.headers['Idempotency-Key'], new RegExp('^gkhn-test-' + id));
  }
  assert.deepEqual(await createTestLinks({ secret: 'sk_test_fake', settings: example, origin, fetcher }), result);
  assert.equal(calls.filter((call) => call.options.method === 'POST').length, 3);
  links[1].active = false;
  await assert.rejects(createTestLinks({ secret: 'sk_test_fake', settings: example, origin, fetcher }), /Reconcile/);
  assert.equal(calls.filter((call) => call.options.method === 'POST').length, 3);
});

test('paid test ticket verifies event, amount and unused refund status and remains closed by default', async (t) => {
  const links = Object.fromEntries(Object.entries(example).map(([id, item]) => [id,
    { ...item, linkId: 'plink_' + id, checkout: 'https://buy.stripe.com/test_' + id }]));
  const env = { PAID_TEST_OPEN: 'true', STRIPE_TEST_SECRET: 'sk_test_fake', PAID_TEST_CATALOG: JSON.stringify(links) };
  const session = 'cs_test_1ExampleSession123';
  const charge = { paid: true, refunded: false, amount_refunded: 0, disputed: false };
  const sale = { id: session, payment_link: 'plink_ball', livemode: false, mode: 'payment', status: 'complete',
    payment_status: 'paid', currency: 'usd', amount_total: 2000, line_items: { has_more: false,
      data: [{ price: { id: 'price_Ball' }, quantity: 1 }] }, payment_intent: { latest_charge: charge } };
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.match(url, /^https:\/\/api\.stripe\.com\/v1\/checkout\/sessions\/cs_test_/);
    return Response.json(sale);
  });
  const get = (path, settings = env) => paid.fetch(new Request(origin + path), settings);
  const closed = await (await get('/', {})).text();
  assert.match(closed, /sales are closed/);
  assert.doesNotMatch(closed, /buy.stripe.com/);
  const open = await (await get('/')).text();
  for (const id of Object.keys(example)) assert.ok(open.includes('https://buy.stripe.com/test_' + id));
  assert.match(open, /March and Prayer Vigil remain free/);
  const receipt = '/receipt?session_id=' + session;
  const confirmed = await (await get(receipt)).text();
  assert.match(confirmed, /The Ball/);
  assert.match(confirmed, /GKHN-P-[A-F0-9]{16}/);
  assert.doesNotMatch(confirmed, /cs_test_/);
  for (const [field, invalid] of [['payment_status', 'unpaid'], ['amount_total', 1], ['livemode', true], ['payment_link', 'plink_unknown']]) {
    const old = sale[field];
    sale[field] = invalid;
    assert.match(await (await get(receipt)).text(), /Ticket not verified/);
    sale[field] = old;
  }
  charge.amount_refunded = 1;
  assert.match(await (await get(receipt)).text(), /Ticket not verified/);
});
