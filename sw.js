// The service worker keeps a copy of every file on the phone, so the app
// works offline. When VERSION changes, the phone downloads the new files and
// throws away the old copy. Bump VERSION (and APP_VERSION in
// shared/version.js) on every release, or Rahel will keep the old version.
const VERSION = '0.8.3';
const CACHE = `rahel-${VERSION}`;

// Every file the app needs. tests/check.mjs fails if a file is missing here.
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'icons/favicon.png',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'art/water-sort.webp',
  'art/arrow-cube.webp',
  'shared/base.css',
  'shared/home.css',
  'shared/game-ui.css',
  'shared/feedback.js',
  'shared/feedback-config.js',
  'shared/haptics.js',
  'shared/pwa.js',
  'shared/rewards.js',
  'shared/rewards-config.js',
  'shared/rng.js',
  'shared/settings.js',
  'shared/sound.js',
  'shared/storage.js',
  'shared/stories.js',
  'shared/version.js',
  'shared/wheel.js',
  'shared/yucky.js',
  'shared/stats.js',
  'shared/stats-config.js',
  'shared/photo-viewer.js',
  'water/',
  'water/index.html',
  'water/water.css',
  'water/game.js',
  'water/logic.js',
  'water/render.js',
  'water/levels.js',
  'water/level-list.js',
  'water/difficulty.js',
  'water/difficulty-worker.js',
  'cube/',
  'cube/index.html',
  'cube/cube.css',
  'cube/game.js',
  'cube/lives.js',
  'cube/logic.js',
  'cube/worker.js',
  'vendor/three/three.module.min.js',
  'vendor/three/LICENSE.txt',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // "reload" skips the browser's own HTTP cache, so we get fresh files.
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('rahel-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(req, { ignoreSearch: true }).then(
        (hit) =>
          hit ||
          fetch(req).catch(() => (req.mode === 'navigate' ? cache.match('index.html') : Response.error())),
      ),
    ),
  );
});
