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

// Shared to the installed app (manifest share_target posts here): keep any file in its own cache, which releases leave alone, and open /share with what came.
const SHARED = "shared-files";
const share = async (req) => {
  const form = await req.formData(), q = new URLSearchParams();
  for (const k of ["text", "url", "name"]) if (typeof form.get(k) === "string" && form.get(k)) q.set(k, form.get(k));
  const file = form.get("file");
  if (file && typeof file !== "string") {
    const at = new URL(`shared/${Date.now().toString(36)}/${encodeURIComponent(file.name || "file")}`, self.location).href;
    await (await caches.open(SHARED)).put(at, new Response(file, { headers: { "Content-Type": file.type || "application/octet-stream" } }));
    q.set("file", at);
    if (!q.has("name")) q.set("name", file.name);
  }
  return Response.redirect(new URL(`share?${q}`, self.location).href, 303);
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method === "POST" && new URL(req.url).pathname.endsWith("/share")) return e.respondWith(share(req));
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  // Child apps (T12): each app installs as its own PWA from /app/<id>/manifest.webmanifest, which the page stored in the child cache
  // (src/utopia/device.ts). Served from there so it survives offline; releases leave this cache alone (it isn't "utopia-…").
  if (/\/app\/[^/]+\/manifest\.webmanifest$/.test(new URL(req.url).pathname))
    return e.respondWith(caches.open("utopia.child").then((c) => c.match(req)).then((hit) => hit ?? fetch(req).catch(() => caches.match(SHELL))));
  if (req.mode === "navigate" && !/\/game-frame\.html$/.test(new URL(req.url).pathname)) { // (a sealed game's frame is a file, not a route)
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

// A reminder tapped (packages/native/reminders.ts shows them here): back to an open Utopia window, else open one at the inbox.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) =>
    open[0] ? open[0].focus() : self.clients.openWindow(new URL(e.notification.data?.url ?? "./", self.location).href)));
});
