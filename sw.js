/*
  Verbatim service worker — makes the app installable and fully offline.

  It caches the app's own files and NOTHING else. It talks to no server other
  than fetching Verbatim's own static files from its own origin, and it never
  sees, stores, or transmits any user text (URL fragments — the part after #
  in share links — are never sent over the network at all, so they never even
  reach this worker's fetch handler in a request URL).

  It connects only when the person asks (owner, 2026-12-24):
  - Once the app is saved on the device, every one of its files comes from the saved copy. Nothing is
    refreshed in the background, so it opens the same with or without a connection.
  - A new version is downloaded only after "Check for a new version" in Settings. Browsers look at this
    one small file by themselves when the page opens, and no page can stop that; what it can do is refuse
    the download: `install` below fails unless the page has left the ASK mark, and a failed install leaves
    the running worker and its saved copy untouched.
  - The old copy is deleted only once the new one is whole. If the browser threw the saved copy away,
    the next connected opening saves it again.

  './' and './index.html' are required for an install; the rest is best-effort: a missing icon must
  never break offline support. (It did once: 'Icons/' has a capital I, and GitHub Pages is case-sensitive.)

  Releasing a new version: bump CACHE_VERSION below.
*/
'use strict';

const CACHE_VERSION = 'v6.13.1';
// "keep" marks a copy whose updates are asked for; copies before 6.3.0 have none, so they move on by themselves once.
const KEEP = 'verbatim-keep-';
const CACHE_NAME = KEEP + CACHE_VERSION;
const ASK = 'verbatim-ask';

// Must match the repository layout exactly — GitHub Pages URLs are
// case-sensitive ('Icons/' ≠ 'icons/').
const PRECACHE_CRITICAL = [
  './',
  './index.html',
];
const PRECACHE_OPTIONAL = [
  './manifest.json',
  './Icons/icon-192.png',
  './Icons/icon-512.png',
  './Icons/maskable-512.png',
  './Icons/apple-touch-icon.png',
  './Icons/favicon.svg',
  './Icons/favicon-32.png',
  './fonts/STIXTwoText-wght.ttf',
  './fonts/STIXTwoText-Italic-wght.ttf',
  './media/demo.jpg', // the still only: the video is fetched when someone plays it
];

async function save() {
  const cache = await caches.open(CACHE_NAME);
  // 'reload': never a stale copy from the browser's own short-lived cache.
  const fresh = (url) => new Request(url, { cache: 'reload' });
  await cache.addAll(PRECACHE_CRITICAL.map(fresh));
  await Promise.allSettled(PRECACHE_OPTIONAL.map((url) => cache.add(fresh(url))));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const kept = (await caches.keys()).filter((k) => k.startsWith(KEEP) && k !== CACHE_NAME);
    if (kept.length && !(await caches.has(ASK))) throw new Error('A new version waits until it is asked for.');
    try {
      await save();
    } catch (err) {
      await caches.delete(CACHE_NAME);
      throw err;
    }
    await caches.delete(ASK);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys())
      if (k.startsWith('verbatim-') && k !== CACHE_NAME) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch other origins
  // Only Tiny's own page is the saved one: get.html and any other page are fetched as themselves (2026-11-20).
  const home = req.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname);
  event.respondWith((async () => {
    const saved = await (await caches.open(CACHE_NAME)).match(home ? './index.html' : req);
    // "no-store" is the page asking what the server has now (the install check).
    if (saved && req.cache !== 'no-store') return saved;
    const res = await fetch(req);
    // The browser threw the saved copy away: save it again while there is a connection.
    if (home && res.ok) event.waitUntil(save().catch(() => {}));
    return res;
  })());
});
