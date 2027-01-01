var CACHE = 'rattl-v2-0f94a8ffb7';
var VER = 'v2-0f94a8ffb7';
var ASSETS = ['./', './index.html', './style.css?v=' + VER, './app.js?v=' + VER, './data.js?v=' + VER, './manifest.webmanifest?v=' + VER, './icon-192.png', './icon-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(ASSETS.map(function (u) { return c.add(u).catch(function () {}); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// The app shell (html/js/css/json) is network-first: a returning visitor always
// gets the deployed version when online, and the copy stored by this worker's own
// install when offline. Icons and other assets stay cache-first.
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  var shell = req.mode === 'navigate' ||
    /\.(html|js|css|json|webmanifest)$/.test(url.pathname) ||
    url.pathname.slice(-1) === '/';

  if (shell) {
    e.respondWith(
      fetch(req).then(function (r) {
        var cp = r.clone();
        caches.open(CACHE).then(function (c) { c.put(req, cp); });
        return r;
      }).catch(function () {
        return caches.open(CACHE).then(function (c) {
          return c.match(req, { ignoreSearch: true }).then(function (hit) {
            return hit || c.match('./index.html');
          });
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.open(CACHE).then(function (c) {
      return c.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (r) {
          if (r && r.ok && r.type === 'basic') { var cp = r.clone(); c.put(req, cp); }
          return r;
        });
      });
    })
  );
});
