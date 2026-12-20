// H059: the service worker (public/sw.js) run against a fake browser: install fills the cache, an offline visit to any route gets the shell,
// built files and anything fetched once are served offline, a new release drops the old cache, outside origins are left alone.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://apps.example.com";
const key = (r: unknown) => (typeof r === "string" ? r : (r as { url: string }).url);

function browser(files: string[] = [], version = "utopia-v1", store = new Map<string, Map<string, Response>>()) {
  let online = true;
  const net = new Map<string, string>([[`${ORIGIN}/`, "<html>shell</html>"], ...files.map((f) => [`${ORIGIN}/${f}`, `file:${f}`] as [string, string])]);
  const fetched: string[] = [];
  const open = async (name: string) => {
    const m = store.get(name) ?? store.set(name, new Map()).get(name)!;
    return {
      add: async (u: string) => { m.set(u, await doFetch(u)); },
      put: async (r: unknown, res: Response) => void m.set(key(r), res),
      match: async (r: unknown) => m.get(key(r))?.clone(),
    };
  };
  async function doFetch(r: unknown): Promise<Response> {
    const u = key(r);
    fetched.push(u);
    if (!online) throw new TypeError("offline");
    const body = net.get(u);
    return body === undefined ? new Response("", { status: 404 }) : new Response(body);
  }
  const caches = {
    open,
    keys: async () => [...store.keys()],
    delete: async (k: string) => store.delete(k),
    match: async (r: unknown) => { for (const m of store.values()) { const h = m.get(key(r)); if (h) return h.clone(); } },
  };
  const handlers: Record<string, (e: unknown) => void> = {};
  const src = readFileSync("public/sw.js", "utf8").replace("const FILES = [];", `const FILES = ${JSON.stringify(files)};`).replace('"utopia-dev"', JSON.stringify(version));
  runInNewContext(src, { self: { location: new URL(`${ORIGIN}/sw.js`), addEventListener: (t: string, h: (e: unknown) => void) => (handlers[t] = h), skipWaiting() {}, clients: { claim: async () => undefined } }, caches, fetch: doFetch, URL, Response, URLSearchParams, Date, encodeURIComponent });
  const wait = async (type: string) => { let p: Promise<unknown> = Promise.resolve(); handlers[type]({ waitUntil: (x: Promise<unknown>) => (p = x) }); await p; };
  const get = async (url: string, mode = "cors"): Promise<Response | undefined> => {
    let out: Promise<Response> | undefined;
    handlers.fetch({ request: { url, method: "GET", mode }, respondWith: (p: Promise<Response>) => (out = p), waitUntil: () => undefined });
    return out && (await out);
  };
  return { install: () => wait("install"), activate: () => wait("activate"), get, go: (v: boolean) => (online = v), net, fetched, store };
}

describe("offline web app", () => {
  it("installs the shell and every built file, then serves a route and those files with no network", async () => {
    const b = browser(["_expo/static/js/entry.js", "assets/icons.ttf"]);
    await b.install();
    b.go(false);
    expect(await (await b.get(`${ORIGIN}/settings`, "navigate"))!.text()).toBe("<html>shell</html>"); // any route is the one page
    expect(await (await b.get(`${ORIGIN}/_expo/static/js/entry.js`))!.text()).toBe("file:_expo/static/js/entry.js");
  });
  it("what was fetched online once (a catalog app, a tool pack file) is there offline; what never was is a failure, not a wrong page", async () => {
    const b = browser();
    b.net.set(`${ORIGIN}/catalog/apps/notes.json`, "{}");
    await b.install();
    await (await b.get(`${ORIGIN}/catalog/apps/notes.json`))!.text();
    await new Promise((r) => setTimeout(r, 0)); // the copy is kept behind the scenes
    b.go(false);
    expect(await (await b.get(`${ORIGIN}/catalog/apps/notes.json`))!.text()).toBe("{}");
    await expect(b.get(`${ORIGIN}/catalog/apps/never.json`)).rejects.toThrow();
  });
  it("the catalog is network first: an index cached before a push never beats the new one (an older index beside a newer app file read as \"App not found\"), and is the offline copy", async () => {
    const b = browser(["catalog/index.json"]); // the install caches the index as it was
    await b.install();
    b.net.set(`${ORIGIN}/catalog/index.json`, "pushed"); // the catalog was pushed since
    expect(await (await b.get(`${ORIGIN}/catalog/index.json`))!.text()).toBe("pushed");
    await new Promise((r) => setTimeout(r, 0));
    b.go(false);
    expect(await (await b.get(`${ORIGIN}/catalog/index.json`))!.text()).toBe("pushed");
  });
  it("a return visit gets the page from the device at once; the network's copy is kept for the next one (ADR 0063)", async () => {
    const b = browser(["a.js"]);
    await b.install();
    b.net.set(`${ORIGIN}/settings`, "<html>newer</html>"); // the network now has a different page
    expect(await (await b.get(`${ORIGIN}/settings`, "navigate"))!.text()).toBe("<html>shell</html>"); // not waiting for it
    await new Promise((r) => setTimeout(r, 0));
    b.go(false);
    expect(await (await b.get(`${ORIGIN}/settings`, "navigate"))!.text()).toBe("<html>newer</html>"); // the refreshed copy, offline
  });
  it("hashed files never ask the network again once cached", async () => {
    const b = browser(["_expo/static/js/entry.js"]);
    await b.install();
    b.fetched.length = 0;
    await (await b.get(`${ORIGIN}/_expo/static/js/entry.js`))!.text();
    expect(b.fetched).toEqual([]);
  });
  it("a new release replaces the old cache", async () => {
    const store = new Map<string, Map<string, Response>>();
    await browser(["a.js"], "utopia-v1", store).install();
    const next = browser(["a.js"], "utopia-v2", store);
    await next.install();
    await next.activate();
    expect([...store.keys()]).toEqual(["utopia-v2"]);
  });
  it("leaves other origins to the page (tool packs and services are fetched by the app, never by the worker)", async () => {
    const b = browser();
    await b.install();
    expect(await b.get("https://tools.example.org/pack.json")).toBeUndefined();
    expect(b.fetched).not.toContain("https://tools.example.org/pack.json");
  });
});
