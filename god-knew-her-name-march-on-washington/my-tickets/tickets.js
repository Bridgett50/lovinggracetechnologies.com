'use strict';
const storageKey = 'gkhn-my-tickets-v1';
const labels = {
  vigil: ['Prayer Vigil', 'Friday, October 22, 2027'],
  march: ['March and Rally', 'Saturday, October 23, 2027']
};
const el = (id) => document.getElementById(id);
const status = (message) => { el('status').textContent = message; };
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;

function validCard(card) {
  if (!Array.isArray(card) || card.length !== 4) return false;
  const [number, event, size, bits] = card;
  if (typeof number !== 'string' || !/^GKHN-\d{6,12}$/.test(number) ||
      !Object.hasOwn(labels, event) || !Number.isInteger(size) ||
      size < 21 || size > 177 || (size - 21) % 4 || typeof bits !== 'string' ||
      bits.length > 5224 || !/^[A-Za-z0-9+/]+={0,2}$/.test(bits)) return false;
  try { return atob(bits).length === Math.ceil(size * size / 8); }
  catch { return false; }
}

function readCards() {
  const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
  if (!Array.isArray(saved) || !saved.every(validCard)) throw new Error('Saved cards unavailable');
  return saved;
}

function qr(card) {
  const [, , size, bits] = card;
  const bytes = atob(bits);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `-4 -4 ${size + 8} ${size + 8}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR code for ' + card[0]);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.style.backgroundColor = 'white';
  const path = document.createElementNS(svg.namespaceURI, 'path');
  const runs = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const bit = row * size + col;
      if (bytes.charCodeAt(bit >> 3) & (128 >> (bit & 7))) runs.push(`M${col} ${row}h1v1h-1z`);
    }
  }
  path.setAttribute('d', runs.join(''));
  svg.append(path);
  return svg;
}

function render(cards) {
  el('empty').hidden = cards.length > 0;
  el('export').disabled = cards.length === 0;
  el('passes').replaceChildren();
  for (const card of cards) {
    const [number, event] = card;
    const item = document.createElement('article');
    const heading = document.createElement('h2');
    heading.textContent = labels[event][0];
    const date = document.createElement('p');
    date.textContent = labels[event][1];
    const label = document.createElement('p');
    label.className = 'ticket-number';
    label.textContent = number;
    const remove = document.createElement('button');
    remove.textContent = 'Remove from this device';
    remove.setAttribute('aria-label', 'Remove ' + number + ' from this device');
    remove.addEventListener('click', () => {
      try {
        const remaining = readCards().filter((saved) => saved[0] !== number);
        localStorage.setItem(storageKey, JSON.stringify(remaining));
        render(remaining);
        status(number + ' was removed from this device.');
      } catch { status('The ticket could not be removed.'); }
    });
    item.append(heading, date, label, qr(card), remove);
    el('passes').append(item);
  }
}

function validateTransfer(cards) {
  if (!Array.isArray(cards) || !cards.length || cards.length > 100 || !cards.every(validCard)) {
    throw new Error('Invalid ticket transfer');
  }
  return cards;
}

function saveCards(incoming) {
  const cards = new Map(readCards().map((card) => [card[0], card]));
  for (const card of incoming) cards.set(card[0], card);
  const saved = validateTransfer([...cards.values()]);
  localStorage.setItem(storageKey, JSON.stringify(saved));
  render(readCards());
  status('Tickets saved on this device.');
}

let incoming = [];
if (location.hash.startsWith('#save=')) {
  try {
    const payload = location.hash.slice(6);
    if (payload.length > 65000) throw new Error('Transfer too large');
    const cards = validateTransfer(JSON.parse(decodeURIComponent(payload)));
    incoming = cards;
    el('incoming').hidden = false;
    el('incoming-message').textContent = `Save ${cards.length === 1 ? 'this ticket' : cards.length + ' tickets'} for offline display.`;
  } catch { status('This ticket transfer could not be opened. Return to your ticket confirmation for a fresh copy.'); }
  history.replaceState(null, '', location.pathname);
}
try { render(readCards()); } catch { status('Saved tickets could not be read in this browser. Use your printed or downloaded copy.'); }
el('save').addEventListener('click', () => {
  try {
    saveCards(incoming);
    incoming = [];
    el('incoming').hidden = true;
  } catch { status('The tickets could not be saved here. Return to your confirmation and download or print a copy.'); }
});
el('import').addEventListener('change', async () => {
  const file = el('import').files[0];
  if (!file) return;
  try {
    if (file.size > 550000) throw new Error('Ticket file too large');
    saveCards(validateTransfer(JSON.parse(await file.text())));
  } catch { status('This ticket file could not be imported.'); }
  el('import').value = '';
});
el('export').addEventListener('click', () => {
  try {
    const cards = validateTransfer(readCards());
    const url = URL.createObjectURL(new Blob([JSON.stringify(cards)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'My-Tickets.gkhn';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch { status('A ticket file could not be exported.'); }
});
if (standalone) el('install').hidden = true;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  const button = el('install-button');
  button.hidden = false;
  button.addEventListener('click', async () => {
    await event.prompt();
    button.hidden = true;
  }, { once: true });
});
if ('serviceWorker' in navigator) {
  if (navigator.serviceWorker.controller?.scriptURL.endsWith('/my-tickets/worker.js')) {
    el('offline-state').textContent = 'This page is ready to open offline.';
  }
  navigator.serviceWorker.register('./worker.js').then(() => {
    function update() {
      if (navigator.serviceWorker.controller?.scriptURL.endsWith('/my-tickets/worker.js')) {
        el('offline-state').textContent = 'This page is ready to open offline.';
      }
    }
    update();
    navigator.serviceWorker.addEventListener('controllerchange', update);
  }).catch(() => { el('offline-state').textContent = 'Offline app setup could not be confirmed. Keep a downloaded or printed copy.'; });
}
