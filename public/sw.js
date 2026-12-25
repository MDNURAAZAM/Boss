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
 *  - "Save for offline" (message SYNC_OFFLINE): downloads every folder page,
 *    the JS/CSS they need, every image and a search index, so the whole
 *    knowledge base can be read (not edited) without a connection.
 */
const VERSION = "v2";
const STATIC_CACHE = `notes-static-${VERSION}`;
const PAGE_CACHE = `notes-pages-${VERSION}`;
const IMAGE_CACHE = `notes-images-${VERSION}`;
const DATA_CACHE = `notes-data-${VERSION}`;
const OFFLINE_URL = "/offline";
const INDEX_URL = "/__offline/index.json";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png", "/manifest.webmanifest"];
const MAX_PAGES = 5000;
const MAX_IMAGES = 10000;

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
      const keep = new Set([STATIC_CACHE, PAGE_CACHE, IMAGE_CACHE, DATA_CACHE]);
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
  if (event.data?.type === "SYNC_OFFLINE") event.waitUntil(syncOffline());
});

// ─── Save everything for offline reading ─────────────────────────────────────
async function broadcast(msg) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  clients.forEach((c) => c.postMessage(msg));
}

/** Runs `fn` over `items` with at most `n` in flight. */
async function pool(items, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      try {
        await fn(item);
      } catch {
        /* one failed item must not stop the rest */
      }
    }
  });
  await Promise.all(workers);
}

const STATIC_RE = /\/_next\/static\/[^"'\s)\\<>]+/g;

let syncing = null;
function syncOffline() {
  if (syncing) return syncing;
  syncing = (async () => {
    const res = await fetch("/api/offline/manifest", { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) {
      const err = new Error(res.status === 401 ? "Signed out" : `Could not load the list of notes (${res.status})`);
      err.status = res.status;
      throw err;
    }
    const manifest = await res.json();
    const origin = self.location.origin;
    const [pages, statics, images, data] = await Promise.all([
      caches.open(PAGE_CACHE),
      caches.open(STATIC_CACHE),
      caches.open(IMAGE_CACHE),
      caches.open(DATA_CACHE),
    ]);
    const total = manifest.pages.length + manifest.images.length;
    let done = 0;
    let lastPost = 0;
    const progress = () => {
      done++;
      const now = Date.now();
      if (now - lastPost > 250 || done === total) {
        lastPost = now;
        broadcast({ type: "SYNC_PROGRESS", done, total });
      }
    };

    // 1. Pages (always refreshed so offline copies match the server).
    const assets = new Set();
    let savedPages = 0;
    await pool(manifest.pages, 4, async (path) => {
      const url = new URL(path, origin).toString();
      try {
        const r = await fetch(url, { credentials: "same-origin", cache: "no-store" });
        if (r.ok && !r.redirected && (r.headers.get("content-type") || "").includes("text/html")) {
          const html = await r.clone().text();
          for (const m of html.matchAll(STATIC_RE)) assets.add(m[0]);
          await pages.put(url, r);
          savedPages++;
        }
      } finally {
        progress();
      }
    });

    // 2. JS/CSS those pages need (immutable, so only fetch what's missing), plus fonts referenced by CSS.
    const fetchStatic = async (a) => {
      if (await statics.match(a)) return;
      const r = await fetch(a);
      if (!r.ok) return;
      if (a.endsWith(".css")) for (const m of (await r.clone().text()).matchAll(STATIC_RE)) assets.add(m[0]);
      await statics.put(a, r);
    };
    await pool([...assets], 6, fetchStatic);
    await pool([...assets], 6, fetchStatic); // second pass picks up fonts found in CSS

    // 3. Images (ids are immutable).
    let savedImages = 0;
    await pool(manifest.images, 4, async (src) => {
      try {
        if (await images.match(src)) {
          savedImages++;
          return;
        }
        const r = await fetch(src, { credentials: "same-origin" });
        if (r.ok) {
          await images.put(src, r);
          savedImages++;
        }
      } finally {
        progress();
      }
    });

    // 4. Search index, and drop pages of folders that no longer exist.
    await data.put(INDEX_URL, new Response(JSON.stringify(manifest.index), { headers: { "Content-Type": "application/json" } }));
    const keep = new Set(manifest.pages.map((p) => new URL(p, origin).toString()));
    for (const req of await pages.keys()) {
      const u = new URL(req.url);
      if (u.pathname.startsWith("/folders/") && !keep.has(u.origin + u.pathname)) await pages.delete(req);
    }

    await broadcast({
      type: "SYNC_DONE",
      at: Date.now(),
      pages: savedPages,
      images: savedImages,
      topics: manifest.index.topics.length,
      failed: manifest.pages.length - savedPages + (manifest.images.length - savedImages),
    });
  })()
    .catch((err) => broadcast({ type: "SYNC_ERROR", status: err && err.status, message: String((err && err.message) || err) }))
    .finally(() => {
      syncing = null;
    });
  return syncing;
}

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
    // Search results link to /folders/x?topic=y – fall back to the saved page without the query.
    const hit = (await cache.match(cacheKey)) || (await cache.match(cacheKey, { ignoreSearch: true }));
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
