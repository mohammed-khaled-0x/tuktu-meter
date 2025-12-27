/* Service Worker - offline first
   - Cache app shell
   - Network-first for config.json (so price updates when online)
*/

const CACHE_NAME = "tuktu-meter-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./admin.html",
  "./css/styles.css",
  "./js/app.js",
  "./js/admin.js",
  "./manifest.webmanifest",
  "./config.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => (k === CACHE_NAME ? null : caches.delete(k))));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // same-origin only
  if (url.origin !== self.location.origin) return;

  // network-first for config.json
  if (url.pathname.endsWith("/config.json") || url.pathname.endsWith("config.json")) {
    event.respondWith(networkFirst(req));
    return;
  }

  // cache-first for everything else
  event.respondWith(cacheFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  if (cached) return cached;
  const fresh = await fetch(req);
  cache.put(req, fresh.clone());
  return fresh;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fresh = await fetch(req);
    cache.put(req, fresh.clone());
    return fresh;
  } catch {
    const cached = await cache.match(req);
    if (cached) return cached;
    return new Response(JSON.stringify({ pricePerMeter: 0.5, updatedAt: null }), {
      headers: { "Content-Type": "application/json" }
    });
  }
}
