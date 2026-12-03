// Offline cache for the game. Cache-first for same-origin files; the list below is precached on install.
// Bump CACHE when any shipped file changes so phones pick up the new version.
const CACHE = 'football3d-iq-v5';
const BASE = self.registration.scope;
const FILES = [
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'vendor/three.module.min.js',
  'vendor/THREE-LICENSE.txt',
  'js/main.js',
  'js/core/audio.js',
  'js/core/storage.js',
  'js/core/util.js',
  'js/data/teams.js',
  'js/game/controller.js',
  'js/game/lineup.js',
  'js/input/controls.js',
  'js/render/glb.js',
  'js/render/people.js',
  'js/render/portrait.js',
  'js/render/stadium.js',
  'js/render/view.js',
  'js/sim/ai.js',
  'js/sim/commentary.js',
  'js/sim/constants.js',
  'js/sim/match.js',
  'js/ui/dom.js',
  'js/ui/screens.js',
  'fonts/cairo-arabic-400.woff2',
  'fonts/cairo-arabic-700.woff2',
  'fonts/cairo-latin-400.woff2',
  'fonts/cairo-latin-700.woff2',
  'sounds/whistle.mp3',
  'sounds/kick.mp3',
  'sounds/goal.mp3',
  'models/head.glb',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(
      FILES.map((f) => cache.add(new URL(f, BASE).href).catch(() => {}))
    )).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
