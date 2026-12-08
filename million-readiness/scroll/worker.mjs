import { page, reply, requestData } from '../shared/http.mjs';
import { scrollClient } from './client.mjs';

export const SHARD_COUNT = 16;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function shardIndex(attempt, databaseCount) {
  return Number.parseInt(attempt[0], 16) % databaseCount;
}

function databasesFor(env) {
  const count = Number(env.SCROLL_DATABASE_COUNT || '8');
  if (![1, 2, 4, 8, SHARD_COUNT].includes(count)) return null;
  const databases = Array.from({ length: count }, (_, index) => env['SCROLL_' + index]);
  return databases.every(Boolean) ? databases : null;
}

async function checked(env, url, token) {
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }),
    signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error('verification temporarily unavailable');
  const result = await response.json();
  return result.success === true && result.action === 'gkhn-scroll' && result.hostname === url.hostname;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const databases = databasesFor(env);
    const open = env.SCROLL_OPEN === 'true' && !!env.TURNSTILE_SECRET && !!env.TURNSTILE_SITE_KEY && !!databases;
    if (request.method === 'GET' && url.pathname === '/') {
      return page('Add Your Name', `<h1>Add Your Name</h1><p>Join the God Knew Her Name Scroll from wherever you are.</p><p>A Scroll entry does not reserve a place at the March or Prayer Vigil.</p><p id="status" role="status">${open ? 'Loading the form.' : 'The Scroll is closed.'}</p><form id="scroll" hidden><label for="name">Name you want to add</label><br><input id="name" maxlength="100" required><p>Your name is saved privately during this pilot.</p><div id="verify"></div><button id="submit" disabled>Add my name</button></form><script src="/scroll.js" defer></script>`);
    }
    if (request.method === 'GET' && url.pathname === '/scroll.js') {
      return new Response(scrollClient, {headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'public, max-age=300' }});
    }
    if (request.method === 'GET' && url.pathname === '/api/config') return reply({ open, siteKey: open ? env.TURNSTILE_SITE_KEY : '' });
    if (request.method !== 'POST' || url.pathname !== '/api/scroll') return reply({ error: 'Page not found.' }, 404);
    if (!open) return reply({ error: 'The Scroll is closed.' }, 503);
    if (request.headers.get('origin') !== url.origin) return reply({ error: 'Open the official Scroll page.' }, 403);
    let data;
    try { data = await requestData(request); } catch { return reply({ error: 'Check your submission.' }, 400); }
    const { attempt, challenge } = data || {};
    const name = typeof data?.name === 'string' ? data.name.trim().normalize('NFC') : '';
    if (typeof attempt !== 'string' || !uuid.test(attempt) || !name || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) {
      return reply({ error: 'Enter a name and try again.' }, 400);
    }
    const database = databases[shardIndex(attempt, databases.length)];
    try {
      // A retry routes to the same small database. The attempt is random and
      // unrelated to the guest’s name or their eligibility for free tickets.
      const byAttempt = database.prepare('SELECT display_name FROM scroll_entries WHERE attempt = ?').bind(attempt);
      const current = await byAttempt.first();
      if (current) return current.display_name === name ? reply({ saved: true }) : reply({ error: 'Start a new entry to change the name.' }, 409);
      if (typeof challenge !== 'string' || !challenge || challenge.length > 2048 || !await checked(env, url, challenge)) {
        return reply({ error: 'Complete verification and try again.' }, 400);
      }
      const [created, read] = await database.batch([
        database.prepare('INSERT INTO scroll_entries VALUES (?, ?, ?) ON CONFLICT(attempt) DO NOTHING RETURNING attempt')
          .bind(attempt, name, Math.floor(Date.now() / 1000)),
        byAttempt
      ]);
      if (read.results[0]?.display_name !== name) return reply({ error: 'Start a new entry to change the name.' }, 409);
      return reply({ saved: true }, created.results.length ? 201 : 200);
    } catch { return reply({ error: 'The Scroll is busy. Please retry on this page.' }, 503); }
  }
};
