import { page, reply, escapeHtml } from '../shared/http.mjs';
import { catalog } from './catalog.mjs';

function configured(env) {
  if (env.PAID_TEST_OPEN !== 'true' || !/^sk_test_[A-Za-z0-9]+$/.test(env.STRIPE_TEST_SECRET || '')) return null;
  const settings = JSON.parse(env.PAID_TEST_CATALOG || 'null');
  const items = catalog(settings);
  const links = new Set();
  const urls = new Set();
  for (const [id, item] of Object.entries(items)) {
    const { linkId, checkout } = settings[id];
    if (!/^plink_[A-Za-z0-9]+$/.test(linkId || '') || links.has(linkId) ||
        !/^https:\/\/buy\.stripe\.com\/test_[A-Za-z0-9]+$/.test(checkout || '') || urls.has(checkout)) {
      throw new Error('Invalid test checkout link.');
    }
    links.add(linkId);
    urls.add(checkout);
    Object.assign(item, { linkId, checkout });
  }
  return items;
}

async function paidTicket(env, items, sessionId) {
  if (!/^cs_test_[A-Za-z0-9]{12,140}$/.test(sessionId || '')) return null;
  const query = new URLSearchParams();
  query.append('expand[]', 'line_items');
  query.append('expand[]', 'payment_intent.latest_charge');
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions/' + sessionId + '?' + query, {
    headers: { Authorization: 'Bearer ' + env.STRIPE_TEST_SECRET }, signal: AbortSignal.timeout(5000)
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Payment verification unavailable');
  const sale = await res.json();
  const item = Object.values(items).find((event) => event.linkId === sale.payment_link);
  const lines = sale.line_items?.data;
  const charge = sale.payment_intent?.latest_charge;
  if (!item || sale.id !== sessionId || sale.livemode !== false || sale.mode !== 'payment' ||
      sale.status !== 'complete' || sale.payment_status !== 'paid' || sale.currency !== 'usd' ||
      sale.amount_total !== item.cents || sale.line_items?.has_more !== false ||
      lines?.length !== 1 || lines[0].price?.id !== item.priceId || lines[0].quantity !== 1 ||
      charge?.paid !== true || charge.refunded !== false || charge.amount_refunded !== 0 || charge.disputed !== false) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionId));
  const reference = 'GKHN-P-' + Array.from(new Uint8Array(hash).subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return { item, reference };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET') return reply({ error: 'Page not found.' }, 404);
    try {
      const items = configured(env);
      if (url.pathname === '/') {
        const cards = items ? Object.values(items).map((item) => `<section><h2>${item.name}</h2><p>${item.date}</p><p>${escapeHtml(item.venue)}</p><p>USD ${(item.cents / 100).toFixed(2)} per ticket, one ticket per checkout.</p><a href="${escapeHtml(item.checkout)}" rel="noreferrer">Open ${item.name} test checkout</a></section>`).join('') : '';
        return page('Special Event Tickets', `<h1>Special Event Tickets</h1><p>The March and Prayer Vigil remain free. Special-event tickets are separate.</p><p>${items ? 'Test checkout only. No real payment is collected.' : 'Special-event sales are closed.'}</p>${cards}`);
      }
      if (url.pathname === '/receipt') {
        if (!items) return reply({ error: 'Test checkout is closed.' }, 503);
        const ticket = await paidTicket(env, items, url.searchParams.get('session_id'));
        if (!ticket) return page('Ticket not verified', '<h1>Ticket not verified</h1><p>There is no confirmed test payment for this link.</p>');
        return page('Special-event test ticket', `<h1>Special-event test ticket</h1><p>${ticket.item.name}</p><p>${ticket.item.date}</p><p>${escapeHtml(ticket.item.venue)}</p><p>Ticket reference <strong>${ticket.reference}</strong></p><p>Test only. No real payment was collected.</p>`);
      }
      return reply({ error: 'Page not found.' }, 404);
    } catch { return reply({ error: 'Test checkout is temporarily unavailable.' }, 503); }
  }
};
