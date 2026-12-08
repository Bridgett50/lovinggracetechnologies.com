'use strict';
const CACHE = 'gkhn-ticket-app-v2';
const ASSETS = ['./', './tickets.css', './tickets.js', '../assets/icons/icon-192.png', '../assets/phoenix-tree.png'];
const allowed = new Set(ASSETS.map((asset) => new URL(asset, self.registration.scope).href));
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...allowed])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith('gkhn-ticket-app-') && key !== CACHE)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const href = event.request.url;
  if (event.request.method !== 'GET' || !allowed.has(href)) return;
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(href)).then((hit) => hit || fetch(event.request)));
});
