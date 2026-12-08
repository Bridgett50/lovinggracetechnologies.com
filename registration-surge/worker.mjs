const eventNames = { vigil: 'Prayer Vigil', march: 'March and Rally' };
const attemptPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const claimPattern = /^[a-f0-9]{64}$/;
const maxBytes = 4096;
const writeRegistration = `
  INSERT INTO registrations (attempt, fingerprint, claim, email, name, city, state, bus, vigil, march, created)
  SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
  WHERE NOT EXISTS (SELECT 1 FROM registrations WHERE attempt = ?)
    AND (SELECT COUNT(*) FROM inventory) = 2
    AND (SELECT capacity - issued FROM inventory WHERE event = 'vigil') >= ?
    AND (SELECT capacity - issued FROM inventory WHERE event = 'march') >= ?
    AND (SELECT COUNT(*) FROM (
      SELECT 1 FROM registrations WHERE email = ? AND created >= ? LIMIT 10
    )) < 10
  RETURNING id
`;
const readAttempt = 'SELECT id, fingerprint, claim, vigil, march FROM registrations WHERE attempt = ?';

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200, extra = {}) {
  return Response.json(data, {
    status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff', ...extra }
  });
}

async function readBody(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, 'Send registration information as JSON.');
  }
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get('content-length') || 0) > maxBytes) {
    throw new RequestError(413, 'Registration information is too long.');
  }
  const buffer = new Uint8Array(maxBytes);
  let count = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (count + value.length > maxBytes) {
      await reader.cancel();
      throw new RequestError(413, 'Registration information is too long.');
    }
    buffer.set(value, count);
    count += value.length;
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, count))); }
  catch { throw new RequestError(400, 'Could not read registration information.'); }
}

function validate(data) {
  if (!data || typeof data !== 'object' || !attemptPattern.test(data.attempt || '')) {
    throw new RequestError(400, 'Your registration attempt could not be identified. Refresh and try again.');
  }
  function name(field, limit, required = true) {
    const value = typeof data[field] === 'string' ? data[field].trim() : '';
    if ((required && !value) || value.length > limit || /[\x00-\x1f\x7f]/.test(value)) {
      throw new RequestError(400, 'Check the name, location and optional bus details.');
    }
    return value;
  }
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new RequestError(400, 'Enter a valid email address.');
  }
  const { vigil, march } = data;
  if (![vigil, march].every((n) => Number.isInteger(n) && n >= 0 && n <= 6) || vigil + march < 1) {
    throw new RequestError(400, 'Choose at least one ticket and no more than six per event.');
  }
  return { email, name: name('name', 100), city: name('city', 100), state: name('state', 100),
    bus: name('bus', 120, false), vigil, march };
}

function hex(bytes) { return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join(''); }

function ordinal(row, seat) {
  return seat <= row.vigil ? 'vigil' : seat <= row.vigil + row.march ? 'march' : null;
}

function numberFor(id, seat) {
  return 'GKHN-9' + String(id).padStart(9, '0') + String(seat).padStart(2, '0');
}

function signedSeat(id, seat) { return new TextEncoder().encode(id + ':' + seat); }

function ticketKey(secret, usage) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

async function registrationResponse(row, fingerprint, origin, replay = false) {
  if (row.fingerprint !== fingerprint) throw new RequestError(409, 'Start a new registration to change these details.');
  const key = await ticketKey(row.claim, 'sign');
  const tickets = await Promise.all(Array.from({ length: row.vigil + row.march }, async (_, index) => {
    const seat = index + 1;
    const signature = hex(await crypto.subtle.sign('HMAC', key, signedSeat(row.id, seat)));
    return { number: numberFor(row.id, seat), event: ordinal(row, seat),
      claim: origin + '/ticket/' + row.id + '/' + seat + '/' + signature };
  }));
  return json({ tickets, replay }, replay ? 200 : 201);
}

async function verifyChallenge(data, env, hostname) {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) {
    throw new RequestError(503, 'Registration is temporarily closed.');
  }
  if (typeof data.challenge !== 'string' || !data.challenge || data.challenge.length > 2048) {
    throw new RequestError(400, 'Complete the verification and try again.');
  }
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: data.challenge }), signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new RequestError(503, 'Verification is temporarily unavailable. Try again.');
  const result = await response.json();
  if (!result.success || result.hostname !== hostname || result.action !== 'gkhn-registration') {
    throw new RequestError(400, 'Verification expired or was unsuccessful. Please try again.');
  }
}

async function register(request, env, url) {
  if (env.REGISTRATION_OPEN !== 'true') throw new RequestError(503, 'Registration is temporarily closed.');
  if (request.headers.get('origin') !== url.origin) throw new RequestError(403, 'Open the official registration page.');
  const data = await readBody(request);
  const input = validate(data);
  const attempt = data.attempt.toLowerCase();
  const fingerprint = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input))));
  const preparedRead = env.DB.prepare(readAttempt).bind(attempt);
  const prior = await preparedRead.first();
  if (prior) return registrationResponse(prior, fingerprint, url.origin, true);

  await verifyChallenge(data, env, url.hostname);
  const claim = hex(crypto.getRandomValues(new Uint8Array(24)));
  const now = Math.floor(Date.now() / 1000);
  // Both statements run in one transaction. Only an inserted row fires the
  // inventory trigger, so replays and refusals cannot consume capacity.
  const [written, lookup] = await env.DB.batch([
    env.DB.prepare(writeRegistration).bind(attempt, fingerprint, claim, input.email, input.name,
      input.city, input.state, input.bus, input.vigil, input.march, now, attempt,
      input.vigil, input.march, input.email, now - 3600),
    preparedRead
  ]);
  const row = lookup.results[0];
  if (row) return registrationResponse(row, fingerprint, url.origin, written.results.length === 0);

  const inventory = (await env.DB.prepare('SELECT event, capacity - issued AS remaining FROM inventory').all()).results;
  if (inventory.length !== 2) throw new RequestError(503, 'Registration inventory is not available.');
  if (inventory.some(({ event, remaining }) => input[event] > remaining)) {
    return json({ error: 'There are not enough tickets for this selection.', remaining: Object.fromEntries(
      inventory.map(({ event, remaining }) => [event, remaining])) }, 409);
  }
  return json({ error: 'Too many registrations from this email in the last hour. Please try again later.' }, 429,
    { 'Retry-After': '3600' });
}

async function claim(env, url) {
  const [, , id, index, token] = url.pathname.split('/');
  if (!/^[1-9][0-9]{0,8}$/.test(id) || !/^(?:[1-9]|1[0-2])$/.test(index) || !claimPattern.test(token)) {
    throw new RequestError(404, 'This ticket could not be found.');
  }
  const row = await env.DB.prepare('SELECT id, claim, vigil, march FROM registrations WHERE id = ?').bind(Number(id)).first();
  const seat = Number(index);
  const event = row && ordinal(row, seat);
  const signature = Uint8Array.from(token.match(/../g), (pair) => Number.parseInt(pair, 16));
  if (!event || !await crypto.subtle.verify('HMAC', await ticketKey(row.claim, 'verify'), signature, signedSeat(row.id, seat))) {
    throw new RequestError(404, 'This ticket could not be found.');
  }
  const ticket = { number: numberFor(row.id, seat), event };
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>March ticket</title><main><h1>Issued ticket</h1><p>' +
    ticket.number + '</p><p>' + eventNames[ticket.event] + '</p><p>God Knew Her Name March on Washington</p></main></html>', {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === 'POST' && url.pathname === '/api/register') return await register(request, env, url);
      if (request.method === 'GET' && url.pathname === '/api/config') {
        return json({ open: env.REGISTRATION_OPEN === 'true', siteKey: env.TURNSTILE_SITE_KEY || '', appUrl: env.APP_URL || '' });
      }
      if (request.method === 'GET' && /^\/ticket\/[^/]+\/[^/]+\/[^/]+$/.test(url.pathname)) return await claim(env, url);
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ticket/')) {
        return json({ error: 'Page not found.' }, 404);
      }
      return env.ASSETS.fetch(request);
    } catch (err) {
      if (err instanceof RequestError) return json({ error: err.message }, err.status);
      // Never send database details or bearer secrets to the client.
      return json({ error: 'Registration is temporarily busy. Retry on this page to keep the same attempt.' }, 503,
        { 'Retry-After': '3' });
    }
  }
};
