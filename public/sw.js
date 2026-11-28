// Service Worker für den Offline-Betrieb.
// Beim Build ersetzt vite.config.js die beiden Platzhalter unten durch die Cache-Version
// (Hash aller Build-Dateien) und die Liste aller Dateien (relativ zum Scope).
// Der Scope ist der Ordner, in dem der Service Worker liegt (z. B. /Gedichtkarte/).

const CACHE_PREFIX = 'gedichtkarte-';
const CACHE_VERSION = 'gedichtkarte-dev';
const PRECACHE_URLS = [];

const scopeUrl = () => self.registration.scope;
const inScope = (path) => new URL(path, scopeUrl()).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      await cache.addAll(PRECACHE_URLS.map(inScope));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_VERSION).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Nur eigene Dateien; nichts von außen anfassen
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(scopeUrl())) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);

      // Seitenaufrufe zuerst aus dem Netz, damit Updates sofort ankommen; offline aus dem Cache
      if (request.mode === 'navigate') {
        try {
          const fresh = await fetch(request);
          // Nur eine echte HTML-Seite als Startseite merken. Ruft jemand direkt eine andere Datei auf
          // (z. B. das Manifest), darf deren Inhalt die gespeicherte Startseite nicht ersetzen.
          const isHtml = (fresh.headers.get('content-type') || '').includes('text/html');
          if (fresh.ok && isHtml) cache.put(inScope('index.html'), fresh.clone()).catch(() => {});
          return fresh;
        } catch (err) {
          const fallback = await cache.match(inScope('index.html'));
          if (fallback) return fallback;
          throw err;
        }
      }

      // Abgleich über die URL (nicht das Request-Objekt): Module-Skripte senden andere Header als fetch()
      const cached = await cache.match(url.href, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && response.type === 'basic') {
          cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch (err) {
        if (request.mode === 'navigate') {
          const fallback = await cache.match(inScope('index.html'));
          if (fallback) return fallback;
        }
        throw err;
      }
    })()
  );
});
