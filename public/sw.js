/* Learning Notes – service worker
 *
 * Strategy (read-only offline experience):
 *  - Static build assets (/_next/static, /icons): cache-first (immutable).
 *  - Images (/api/images/*): cache-first (ids are immutable).
 *  - Page navigations + RSC payloads: network-first, fall back to cache,
 *    then to the /offline page.
 *  - Everything else (server actions, POST, auth, search API): network only.
 *    Writes are NEVER queued or replayed offline, so offline edits can't
 *    silently overwrite server data.
 */
const VERSION = "v1";
const STATIC_CACHE = `notes-static-${VERSION}`;
const PAGE_CACHE = `notes-pages-${VERSION}`;
const IMAGE_CACHE = `notes-images-${VERSION}`;
const OFFLINE_URL = "/offline";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png", "/manifest.webmanifest"];
const MAX_PAGES = 200;
const MAX_IMAGES = 400;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, PAGE_CACHE, IMAGE_CACHE]);
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("notes-") && !keep.has(k)).map((k) => caches.delete(k)));
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "CLEAR_CACHES") {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k)))),
    );
  }
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function cacheFirst(request, cacheName, max) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === "basic") {
    cache.put(request, res.clone());
    if (max) trim(cacheName, max);
  }
  return res;
}

async function networkFirst(event, cacheKey) {
  const cache = await caches.open(PAGE_CACHE);
  try {
    const preload = event.preloadResponse ? await event.preloadResponse : undefined;
    const res = preload || (await fetch(event.request));
    // Only cache successful, same-origin, non-redirected pages (never the login page).
    if (res.ok && res.type === "basic" && !res.redirected && !new URL(res.url).pathname.startsWith("/login")) {
      cache.put(cacheKey, res.clone());
      trim(PAGE_CACHE, MAX_PAGES);
    }
    return res;
  } catch {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    if (event.request.mode === "navigate") {
      return (await caches.match(OFFLINE_URL)) || new Response("Offline", { status: 503 });
    }
    return new Response("", { status: 503, statusText: "Offline" });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never touch auth, search or other API calls (except images).
  if (url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/images/")) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (url.pathname.startsWith("/api/images/")) {
    event.respondWith(cacheFirst(request, IMAGE_CACHE, MAX_IMAGES));
    return;
  }

  // Full page loads: network-first with offline fallback.
  // RSC payloads (client-side navigations) are deliberately NOT cached: they
  // depend on the router state header. When offline they fail, and Next.js
  // falls back to a full navigation, which is served from this page cache.
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(event, url.toString()));
  }
});
