// Runs on the computers at the counter (Sell). It keeps one page: /counter, with its scripts and styles.
// No internet and somebody opens the system: that page comes. Everything else goes to the server as always.
const CACHE = "pharmacyms-counter";
const PAGE = "/counter";

async function keep() {
  const res = await fetch(PAGE, { cache: "no-store", credentials: "omit" });
  if (!res.ok || res.redirected) throw new Error("The page is not ready.");
  const html = await res.clone().text();
  const files = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)<>&]+/g) ?? [])];
  if (!files.length) throw new Error("The page is not complete.");
  const cache = await caches.open(CACHE);
  await Promise.all(
    files.map(async (f) => {
      if (await cache.match(f)) return;
      const r = await fetch(f);
      if (!r.ok) throw new Error(f);
      await cache.put(f, r);
    }),
  );
  // The page is last: an old page with its old files stays until the new one is complete.
  await cache.put(PAGE, res);
  const now = new Set([PAGE, ...files]);
  for (const r of await cache.keys()) {
    const { pathname, search } = new URL(r.url);
    if (!now.has(pathname + search)) await cache.delete(r);
  }
}

self.addEventListener("install", (e) => {
  e.waitUntil(keep());
  self.skipWaiting();
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  if (e.data === "keep") e.waitUntil(keep().catch(() => {}));
});

const DOWN = [502, 503, 504, 522, 523, 524];
const WAIT_MS = 12000;

async function open(req, url) {
  const saved = await caches.match(PAGE, { cacheName: CACHE });
  if (!saved) return fetch(req);
  let timer;
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, no) => (timer = setTimeout(() => no(new Error("slow")), WAIT_MS))),
    ]);
    if (!DOWN.includes(res.status)) return res;
  } catch {
    // no internet
  } finally {
    clearTimeout(timer);
  }
  return url.pathname === PAGE ? saved : Response.redirect(`${PAGE}?off=1`);
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") {
    if (!url.pathname.startsWith("/api/")) e.respondWith(open(e.request, url));
  } else if (url.pathname.startsWith("/_next/static/"))
    e.respondWith(caches.match(e.request, { cacheName: CACHE }).then((r) => r ?? fetch(e.request)));
});
