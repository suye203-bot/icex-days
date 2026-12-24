/* ICEx Days service worker: static shell cache-first, data/*.json network-first. */
var CACHE = 'icex-days-v1';
var SHELL = [
  './',
  'index.html',
  'assets/css/style.css',
  'assets/js/logic.js',
  'assets/js/app.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; /* remote thumbnails: browser default */

  var isData = /\/data\/[^/]+\.(json|ics)$/.test(url.pathname) ||
    /\/config\/watchlist\.json$/.test(url.pathname);
  if (isData) {
    /* network-first so fresh scrapes show immediately; cache is offline fallback */
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || new Response('{"items":[]}', {
            headers: { 'Content-Type': 'application/json' }
          });
        });
      })
    );
    return;
  }
  /* static shell: cache-first, refresh in background */
  event.respondWith(
    caches.match(req).then(function (hit) {
      var network = fetch(req).then(function (res) {
        if (res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || network;
    })
  );
});
