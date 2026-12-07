// Utopia offline: pages come from the network when there is one, else from the last copy;
// everything else (hashed code, icons, catalog apps) is served from cache and refreshed behind the scenes.
const FILES = []; // every built file: scripts/pwa.mjs fills this in after `expo export -p web`
const CACHE = "utopia-dev"; // and versions it, so each release installs fresh and drops the old one
const SHELL = new URL("./", self.location).href;

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([ // one missing file must not undo the whole install
    c.add(SHELL), ...FILES.map((f) => c.add(new URL(f, self.location).href).catch(() => undefined)),
  ])));
});
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("utopia-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()),
));

const keep = (req, res) => {
  if (res.ok) {
    const copy = res.clone(); // now: the page reads the body next
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    // every route is the same single page
    e.respondWith(fetch(req).then((res) => (res.ok && keep(SHELL, res), res)).catch(() => caches.match(SHELL)));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => {
    const net = fetch(req).then((res) => keep(req, res));
    if (hit) net.catch(() => undefined);
    return hit ?? net;
  }));
});
