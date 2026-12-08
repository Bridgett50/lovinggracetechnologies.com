'use strict';
const el = (id) => document.getElementById(id);
const form = el('form');
const storageKey = 'gkhn-surge-registration-attempt-v1';
const labels = { vigil: 'Prayer Vigil', march: 'March and Rally' };
const appPath = '/god-knew-her-name-march-on-washington/my-tickets/';
let appUrl;
let widget;
let challenge = '';
let busy = false;
let pendingAttempt;
const status = (message) => { el('status').textContent = message; };

for (const event of Object.keys(labels)) {
  for (let count = 0; count <= 6; count++) form.elements[event].add(new Option(String(count), String(count)));
}
function updateButton() { el('register').disabled = busy || !challenge; }

async function attemptFor(fields) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields))));
  const signature = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  // Storage contains the attempt ID and a digest, never the registration fields.
  try { pendingAttempt ||= JSON.parse(sessionStorage.getItem(storageKey) || 'null'); } catch { /* Memory fallback. */ }
  if (pendingAttempt?.signature !== signature) {
    pendingAttempt = { signature, id: crypto.randomUUID() };
    try { sessionStorage.setItem(storageKey, JSON.stringify(pendingAttempt)); } catch { /* Memory fallback. */ }
  }
  return pendingAttempt.id;
}

function cardFor(ticket) {
  const qr = qrcode(0, 'M');
  qr.addData(ticket.claim);
  qr.make();
  const size = qr.getModuleCount();
  const bytes = new Uint8Array(Math.ceil(size * size / 8));
  const canvas = document.createElement('canvas');
  const units = 6;
  canvas.width = canvas.height = (size + 8) * units;
  canvas.className = 'ticket-qr';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Ticket QR code for ' + ticket.number);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!qr.isDark(y, x)) continue;
      const bit = y * size + x;
      bytes[bit >> 3] |= 128 >> (bit & 7);
      context.fillRect((x + 4) * units, (y + 4) * units, units, units);
    }
  }
  const card = [ticket.number, ticket.event, size, btoa(String.fromCharCode(...bytes))];
  const item = document.createElement('article');
  const heading = document.createElement('h3');
  heading.textContent = labels[ticket.event];
  const number = document.createElement('p');
  number.textContent = ticket.number;
  item.append(heading, number, canvas);
  el('tickets').append(item);
  return card;
}

function showTickets(tickets) {
  el('tickets').replaceChildren();
  const cards = tickets.map(cardFor);
  if (appUrl) {
    const destination = new URL(appUrl);
    destination.hash = 'save=' + encodeURIComponent(JSON.stringify(cards));
    el('app-link').href = destination.href;
    el('app-link').hidden = false;
  }
  form.hidden = true;
  el('ready').hidden = false;
  el('ready-heading').focus();
  status('');
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy || !challenge) return;
  const fields = Object.fromEntries(new FormData(form));
  fields.vigil = Number(fields.vigil);
  fields.march = Number(fields.march);
  if (!(fields.vigil + fields.march)) { status('Choose at least one ticket.'); return; }
  busy = true;
  el('fields').disabled = el('quantities').disabled = true;
  updateButton();
  status('Saving your registration…');
  try {
    const attempt = await attemptFor(fields);
    const response = await fetch('./api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...fields, attempt, challenge }) });
    const result = await response.json();
    if (response.ok) showTickets(result.tickets);
    else status(result.error || 'Registration is busy. Try again on this page.');
  } catch { status('Could not confirm registration. Try again here to keep the same attempt.'); }
  finally {
    busy = false;
    el('fields').disabled = el('quantities').disabled = false;
    challenge = '';
    if (!form.hidden) turnstile.reset(widget);
    updateButton();
  }
});
el('print').addEventListener('click', () => window.print());
el('new').addEventListener('click', () => {
  pendingAttempt = null;
  try { sessionStorage.removeItem(storageKey); } catch { /* Memory fallback. */ }
  form.reset();
  form.hidden = false;
  el('ready').hidden = true;
  el('tickets').replaceChildren();
  el('app-link').removeAttribute('href');
  el('app-link').hidden = true;
  turnstile.reset(widget);
  form.elements.name.focus();
});
async function start() {
  try {
    const { open, siteKey, appUrl: configured } = await (await fetch('./api/config')).json();
    if (!open || !siteKey) { status('Registration is temporarily closed.'); return; }
    const app = new URL(configured);
    if (app.protocol === 'https:' && app.pathname === appPath && !app.username && !app.password) appUrl = app.href;
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.onload = () => {
      widget = turnstile.render('#challenge', { sitekey: siteKey, action: 'gkhn-registration',
        callback(token) { challenge = token; updateButton(); },
        'expired-callback'() { challenge = ''; updateButton(); },
        'error-callback'() { challenge = ''; updateButton(); status('Verification is temporarily unavailable.'); }
      });
      form.hidden = false;
      status('');
    };
    script.onerror = () => status('Verification could not load. Please try again.');
    document.head.append(script);
  } catch { status('Registration is temporarily unavailable.'); }
}
start();
