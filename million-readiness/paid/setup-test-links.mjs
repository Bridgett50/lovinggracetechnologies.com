import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { catalog } from './catalog.mjs';

export async function createTestLinks({ secret, settings, origin, fetcher = fetch }) {
  if (!/^sk_test_[A-Za-z0-9]+$/.test(secret || '')) throw new Error('Only a Stripe test secret can be used.');
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || !url.hostname.endsWith('.workers.dev')) {
    throw new Error('Use the exact HTTPS Workers staging origin.');
  }
  const configured = catalog(settings);
  async function stripe(path, method, body, key) {
    const response = await fetcher('https://api.stripe.com/v1/' + path, {
      method, headers: { Authorization: 'Bearer ' + secret, ...(key ? { 'Idempotency-Key': key } : {}) }, body
    });
    if (!response.ok) throw new Error('Stripe test setup failed with HTTP ' + response.status);
    return response.json();
  }
  // Confirm all three Prices before making any Stripe writes.
  for (const item of Object.values(configured)) {
    const price = await stripe('prices/' + item.priceId, 'GET');
    if (price.id !== item.priceId || price.active !== true || price.livemode !== false ||
        price.currency !== 'usd' || price.unit_amount !== item.cents || price.type !== 'one_time') {
      throw new Error('A Stripe test Price does not match the configured event.');
    }
  }
  const known = [];
  let after = '';
  for (let page = 0; page < 100; page++) {
    const params = new URLSearchParams({ limit: '100' });
    if (after) params.set('starting_after', after);
    const list = await stripe('payment_links?' + params, 'GET');
    if (!Array.isArray(list.data) || typeof list.has_more !== 'boolean') throw new Error('Could not verify existing links.');
    known.push(...list.data.filter((link) => link.metadata?.gkhn_campaign === 'march-washington-2027'));
    if (!list.has_more) break;
    const next = list.data.at(-1)?.id;
    if (!next || next === after || page === 99) throw new Error('Could not reconcile all existing links.');
    after = next;
  }
  const plan = Object.entries(configured).map(([id, item]) => {
    const body = new URLSearchParams({
      'line_items[0][price]': item.priceId, 'line_items[0][quantity]': '1',
      'restrictions[completed_sessions][limit]': String(item.capacity),
      'payment_method_types[0]': 'card',
      'metadata[gkhn_event]': id,
      'metadata[gkhn_campaign]': 'march-washington-2027',
      'after_completion[type]': 'redirect',
      'after_completion[redirect][url]': origin + '/receipt?session_id={CHECKOUT_SESSION_ID}'
    });
    const signature = createHash('sha256').update(body.toString()).digest('hex');
    const matches = known.filter((link) => link.metadata.gkhn_event === id);
    if (matches.length > 1 || matches.some((link) => link.metadata.gkhn_configuration !== signature ||
        link.restrictions?.completed_sessions?.limit !== item.capacity || link.active !== true)) {
      throw new Error('Reconcile the existing Stripe test link for ' + id + ' before continuing.');
    }
    body.set('metadata[gkhn_configuration]', signature);
    return { id, item, body, signature, existing: matches[0] };
  });
  const result = {};
  for (const { id, item, body, signature, existing } of plan) {
    const link = existing || await stripe('payment_links', 'POST', body, 'gkhn-test-' + id + '-' + signature);
    if (link.livemode !== false || !/^plink_[A-Za-z0-9]+$/.test(link.id || '') ||
        !/^https:\/\/buy\.stripe\.com\/test_[A-Za-z0-9]+$/.test(link.url || '')) {
      throw new Error('Stripe returned an unexpected checkout link.');
    }
    result[id] = { ...item, linkId: link.id, checkout: link.url };
  }
  return result;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const settings = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const result = await createTestLinks({ secret: process.env.STRIPE_TEST_SECRET, settings, origin: process.env.PAID_STAGING_ORIGIN });
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
