// Keeps the app working without internet. make-phone.ps1 fills in VERSION and FILES.
'use strict';
const VERSION = '5264edf5f1ad';
const FILES = ['./', 'app.css', 'app.js', 'apple-touch-icon.png', 'backend.js', 'cards.gz', 'cards-info.json', 'engine.js', 'icon-192.png', 'icon-512.png', 'identify.js', 'index.html', 'manifest.webmanifest', 'report.js', 'sample-collection.csv', 'scan.js', 'start.js', 'wins.js'];
const APP = 'app-' + VERSION, READER = 'reader-v1';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== APP && k !== READER).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // The app's own files: from the saved copy, so it opens offline. A new version replaces the copy.
    e.respondWith(caches.open(APP).then(async c => (await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
  } else if (url.hostname === 'cdn.jsdelivr.net') {
    // The card reader's files never change for one version number, so keep the first copy.
    e.respondWith(caches.open(READER).then(async c => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r;
    }));
  }
});
