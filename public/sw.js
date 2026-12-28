// Utopia offline and fast (ADR 0063): the page and everything else come from the cache at once and are refreshed behind the scenes (stale-while-revalidate), so a slow
// or flaky network never holds up a return visit and offline is the same as online; hashed code never asks the network again.
const FILES = []; // every built file: scripts/pwa.mjs fills this in after `expo export -p web`
const CACHE = "utopia-dev"; // and versions it, so each release installs fresh and drops the old one
const EXTRA = ["splash.js", "manifest.webmanifest", "icon-192.png", "catalog/index.json", "catalog-games/index.json"]; // beside the build: the script that lifts the splash, the icons and the app lists (Discover, search) work offline too
const SHELL = new URL("./", self.location).href;
const HASHED = /\/(_expo\/static|assets)\//; // file names carry a content hash: a cached copy is the copy, no need to ask the network

self.addEventListener("install", (e) => {
  self.skipWaiting();
  // the page and the scripts first, then the rest a few at a time, so the install never starves what the open page is still downloading. A missing page or script refuses
  // the install, so the old worker and its copy stay (activate drops them only for a complete one); any other missing file must not undo it
  const first = FILES.filter((f) => /\.js$/.test(f)), rest = FILES.filter((f) => !/\.js$/.test(f)), todo = [...EXTRA, ...first, ...rest];
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    const get = (u) => c.add(HASHED.test(u) ? u : new Request(u, { cache: "reload" })); // an unhashed file may still be the last release's in the browser's own cache
    await get(SHELL);
    const lane = async () => { for (let f = todo.shift(); f; f = todo.shift()) await get(new URL(f, self.location).href).catch((err) => { if (f.endsWith(".js")) throw err; }); };
    await Promise.all([lane(), lane(), lane(), lane()]);
  }));
});
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("utopia-") && k !== CACHE && k !== "utopia-tools") /* the downloaded tools outlive releases (toolload.ts) */.map((k) => caches.delete(k))))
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
  // (packages/device/device.ts). Served from there so it survives offline; releases leave this cache alone (it isn't "utopia-…").
  if (/\/app\/[^/]+\/manifest\.webmanifest$/.test(new URL(req.url).pathname))
    return e.respondWith(caches.open("utopia.child").then((c) => c.match(req)).then((hit) => hit ?? fetch(req).catch(() => caches.match(SHELL))));
  if (req.mode === "navigate" && /^gallery(\/|$)/.test(req.url.slice(SHELL.length).split(/[?#]/)[0])) return; // the template gallery is its own pages, never the app's: kept as the start page they would open instead of it
  if (req.mode === "navigate" && (!/\.(html|json|webmanifest|txt|xml|js|png|svg)$/.test(new URL(req.url).pathname) || req.url.split(/[?#]/)[0] === `${SHELL}index.html`)) { // (a path naming a file is that file, not a route)
    // every route is the same single page: the copy on the device first (Home draws without waiting for the network), a fresh one fetched behind it for the next visit
    e.respondWith(caches.match(SHELL).then((hit) => {
      // a newer release's page is not kept here: it names scripts this copy lacks; its own worker stores both together
      const mine = async (res) => { const build = (await res.clone().text()).match(/name="utopia-build" content="([0-9a-f]+)"/)?.[1]; if (!build || CACHE === `utopia-${build}`) keep(SHELL, res); };
      const net = fetch(req).then(async (res) => { if (res.ok) await mine(res); return res; });
      if (hit) { e.waitUntil(net.catch(() => undefined)); return hit; }
      return net.catch(() => caches.match(SHELL).then((r) => r ?? Response.error()));
    }));
    return;
  }
  // The signed tool list too: a kept one served first hid tool updates and the publisher's switch-off.
  // The catalog (index and app files) is not content-hashed and changes without a new build: network first, so an index and the file it lists are always from the same push
  // (stale-while-revalidate served an older index beside a newer file, and the rev check then said "App not found"); the cached copy is only for offline.
  if (/\/catalog(-games)?\/|\/toolpack\/index\.json$/.test(new URL(req.url).pathname)) return e.respondWith(fetch(req, { cache: "no-cache" }).then((res) => keep(req, res)).catch((err) => caches.match(req).then((hit) => { if (!hit) throw err; return hit; })));
  e.respondWith(caches.match(req).then((hit) => {
    if (hit && HASHED.test(new URL(req.url).pathname)) return hit;
    const net = fetch(req).then((res) => keep(req, res));
    if (hit) { e.waitUntil(net.catch(() => undefined)); return hit; }
    return net;
  }));
});

// A reminder tapped (packages/native/reminders.ts shows them here): back to an open Utopia window, else open one at the inbox.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) =>
    open[0] ? open[0].focus() : self.clients.openWindow(new URL(e.notification.data?.url ?? "./", self.location).href)));
});

// Periodic Background Sync (installed Chromium web apps; packages/native/background.ts asks for it): a browser wake can't run an app's action here, so it
// nudges every open Utopia window to run what is due, which also reaches windows the browser has throttled in the background.
self.addEventListener("periodicsync", (e) => {
  if (e.tag === "utopia-schedule") e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => all.forEach((c) => c.postMessage("utopia-tick"))));
});
