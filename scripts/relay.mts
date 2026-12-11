// Sync relay: tsx scripts/relay.mts [port=8787] [dir=relay-data]
// Stores one encrypted blob per space with a revision number. It can't read anything: no keys ever reach it.
// (The connector routes, /fwd and /hook, see what passes through them in transit: see that block.)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
// connectors (block below)
import type { IncomingMessage, ServerResponse } from "node:http";
import { CONNECTORS } from "../packages/connectors";
import { fwdRefusal } from "../src/utopia/connector";
import { type Format, type Published, mime, render, served } from "../src/utopia/feed";
import { lockOf, sealTo } from "../packages/runner/hookbox";

const port = Number(process.argv[2] ?? 8787), dir = process.env.RELAY_DIR ?? process.argv[3] ?? "relay-data", MAX = 8 << 20;
mkdirSync(dir, { recursive: true });
const file = (id: string) => `${dir}/${id}.json`;
const load = (id: string) => { try { return JSON.parse(readFileSync(file(id), "utf8")); } catch { return { rev: 0 }; } };

// --- Connectors (docs/design/connectors.md), apart from sync ---
// POST /fwd: one connector call passed on to that connector's own service, the answer streamed back (for services that refuse
// browsers). Sees the call in transit; never logs or stores headers or bodies. RELAY_FWD=off turns it off, =builtin keeps it to
// the built-in connectors' services. /hook/<id>: webhooks. PUT registers (the device sends the hash of its drain key), POST
// queues what a service posts, sealed to the id (a public key) so only the device opens it, GET with x-hook-key drains it.
const FWD = process.env.RELAY_FWD ?? "on", CAP = 1_000_000, HOOK_CAP = 16_384, HOOK_Q = 50, HOOK_TTL = 3 * 864e5;
const BUILTIN = [...new Set(Object.values(CONNECTORS).filter((c) => c.base !== "ask").map((c) => new URL(c.base).origin))];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"], DROP = new Set(["host", "connection", "content-length", "transfer-encoding", "cookie", "origin", "referer", "keep-alive", "upgrade", "te", "trailer", "proxy-authorization"]);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,POST,OPTIONS", "access-control-allow-headers": "content-type,x-hook-key", "access-control-expose-headers": "x-relay-error,mcp-session-id,www-authenticate" };
type Hook = { lock: string; q: { at: number; box: string }[] };
const hookFile = (id: string) => `${dir}/hooks/${id}.json`;
const loadHook = (id: string): Hook | null => { try { return JSON.parse(readFileSync(hookFile(id), "utf8")); } catch { return null; } };
/** The request body as text, or null past `max` bytes. */
const bodyOf = (req: IncomingMessage, max: number) => new Promise<string | null>((done) => {
  const parts: Buffer[] = [];
  let n = 0;
  req.on("data", (c: Buffer) => ((n += c.length) <= max && parts.push(c)));
  req.on("end", () => done(n > max ? null : Buffer.concat(parts).toString("utf8")));
  req.on("error", () => done(null));
});
type Out = (code: number, body?: unknown, why?: string) => void;

async function forward(req: IncomingMessage, res: ServerResponse, out: Out) {
  if (req.method !== "POST") return out(405, { error: "method" });
  if (FWD === "off") return out(403, {}, "forwarding is off on this relay");
  let e: { url?: unknown; base?: unknown; method?: unknown; headers?: unknown; body?: unknown };
  try {
    e = JSON.parse((await bodyOf(req, 2 * CAP)) ?? "");
  } catch {
    return out(400, {}, "not a call");
  }
  if (typeof e.url !== "string" || typeof e.base !== "string") return out(400, {}, "not a call");
  const no = fwdRefusal(e.url, e.base, BUILTIN) || (FWD === "builtin" && !BUILTIN.includes(new URL(e.url).origin) ? "only built-in connectors here" : "");
  if (no) return out(403, {}, no);
  const method = METHODS.includes(String(e.method)) ? String(e.method) : "GET";
  const headers = Object.fromEntries(Object.entries(e.headers && typeof e.headers === "object" ? e.headers : {}).filter(([k, v]) => typeof v === "string" && !DROP.has(k.toLowerCase())));
  let r: Response;
  try {
    r = await fetch(e.url, { method, headers, body: method === "GET" || typeof e.body !== "string" ? undefined : e.body, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  } catch {
    return out(502, {}, "couldn't reach the service");
  }
  const pass = Object.fromEntries(["mcp-session-id", "www-authenticate"].flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)!]] : []))); // an MCP session, and where to sign in
  res.writeHead(r.status, { ...CORS, ...pass, "content-type": r.headers.get("content-type") ?? "application/octet-stream" });
  let n = 0;
  try {
    for await (const c of (r.body ?? []) as AsyncIterable<Uint8Array>) {
      if ((n += c.length) > CAP) return void res.destroy(); // too big: cut off, so the device's call fails
      res.write(c);
    }
    res.end();
  } catch {
    res.destroy(); // timed out mid-answer
  }
}

async function hookRoute(req: IncomingMessage, id: string, out: Out) {
  const h = loadHook(id), now = Date.now(), q = (h?.q ?? []).filter((x) => now - x.at < HOOK_TTL);
  if (req.method === "PUT") {
    const lock = (JSON.parse((await bodyOf(req, 1024)) ?? "{}") as { lock?: unknown }).lock;
    if (typeof lock !== "string" || !/^[0-9a-f]{64}$/.test(lock)) return out(400, { error: "lock" });
    if (h && h.lock !== lock) return out(409, { error: "taken" });
    mkdirSync(`${dir}/hooks`, { recursive: true });
    writeFileSync(hookFile(id), JSON.stringify({ lock, q }));
    return out(200, { ok: true });
  }
  if (!h) return out(404, { error: "no such hook" });
  if (req.method === "POST") {
    const body = await bodyOf(req, HOOK_CAP);
    if (body === null) return out(413, { error: "too big" });
    if (q.length >= HOOK_Q) return out(429, { error: "queue full" });
    writeFileSync(hookFile(id), JSON.stringify({ lock: h.lock, q: [...q, { at: now, box: sealTo(id, body) }] }));
    return out(202, { ok: true });
  }
  if (req.method !== "GET") return out(405, { error: "method" });
  if (lockOf(String(req.headers["x-hook-key"] ?? "")) !== h.lock) return out(403, { error: "key" });
  writeFileSync(hookFile(id), JSON.stringify({ lock: h.lock, q: [] }));
  return out(200, { items: q.map((x) => x.box) });
}

/** /fwd and /hook/<id>: true when it answered. */
function connectorRoutes(req: IncomingMessage, res: ServerResponse) {
  const path = (req.url ?? "").split("?")[0], hook = /^\/hook\/([0-9a-f]{64})$/.exec(path)?.[1];
  if (path !== "/fwd" && !hook) return false;
  const out: Out = (code, body, why) => {
    if (res.headersSent) return void res.destroy();
    res.writeHead(code, { ...CORS, "content-type": "application/json", ...(why && { "x-relay-error": why }) });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  if (req.method === "OPTIONS") return out(204), true;
  (hook ? hookRoute(req, hook, out) : forward(req, res, out)).catch(() => out(400, { error: "bad request" }));
  return true;
}
// --- end connectors ---

// --- Published data (docs/design/publish.md), read-only and outward ---
// /p/<id> and /p/<id>.<rss|ics|json>: a list the device chose to publish. GET is public and unauthenticated (the whole point is a
// shareable link); it serves only a format the owner turned on. PUT { lock, pub } creates or replaces it (lock = sha256 of the
// owner's key, like hooks); DELETE with x-pub-key revokes the whole link. The relay stores the pushed Published payload as-is; it
// never reads into an app and nothing flows back. RELAY_PUB=off turns publishing off on this relay.
const PUB = process.env.RELAY_PUB ?? "on", PUB_CAP = 2 << 20;
type Pub = { lock: string; pub: Published };
const pubFile = (id: string) => `${dir}/pub/${id}.json`;
const loadPub = (id: string): Pub | null => { try { return JSON.parse(readFileSync(pubFile(id), "utf8")); } catch { return null; } };

async function publishRoute(req: IncomingMessage, res: ServerResponse, id: string, ext: string): Promise<boolean> {
  const out: Out = (code, body, why) => {
    if (res.headersSent) return void res.destroy();
    res.writeHead(code, { ...CORS, "content-type": "application/json", ...(why && { "x-relay-error": why }) });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  if (req.method === "OPTIONS") return out(204), true;
  if (PUB === "off") return out(403, {}, "publishing is off on this relay"), true;
  if (req.method === "PUT") {
    let e: { lock?: unknown; pub?: unknown };
    try { e = JSON.parse((await bodyOf(req, PUB_CAP)) ?? ""); } catch { return out(400, {}, "not json"), true; }
    if (typeof e.lock !== "string" || !/^[0-9a-f]{64}$/.test(e.lock)) return out(400, { error: "lock" }), true;
    const pub = e.pub as Published | undefined;
    if (!pub || typeof pub.title !== "string" || !Array.isArray(pub.items) || typeof pub.formats !== "object") return out(400, { error: "payload" }), true;
    const had = loadPub(id);
    if (had && had.lock !== e.lock) return out(409, { error: "taken" }), true; // someone else owns this id (astronomically unlikely)
    mkdirSync(`${dir}/pub`, { recursive: true });
    writeFileSync(pubFile(id), JSON.stringify({ lock: e.lock, pub }));
    return out(200, { ok: true }), true;
  }
  if (req.method === "DELETE") {
    const had = loadPub(id);
    if (!had) return out(404, { error: "no such page" }), true;
    if (lockOf(String(req.headers["x-pub-key"] ?? "")) !== had.lock) return out(403, { error: "key" }), true;
    rmSync(pubFile(id), { force: true });
    return out(200, { ok: true }), true;
  }
  if (req.method !== "GET") return out(405, { error: "method" }), true;
  const had = loadPub(id), fmt = (ext || "page") as Format;
  if (!had || !served(had.pub, fmt)) return out(404, { error: "not published" }), true;
  const self = `${req.headers["x-forwarded-proto"] ?? "https"}://${req.headers.host ?? ""}/p/${id}`;
  res.writeHead(200, { ...CORS, "content-type": mime[fmt], "last-modified": new Date(had.pub.updated).toUTCString() });
  res.end(render(had.pub, fmt, self));
  return true;
}
// --- end published data ---

export const relay = createServer((req, res) => {
  if (connectorRoutes(req, res)) return;
  const p = /^\/p\/([0-9a-f]{32})(?:\.(rss|ics|json))?$/.exec((req.url ?? "").split("?")[0]);
  if (p) return void publishRoute(req, res, p[1], p[2] ?? "").catch(() => res.headersSent ? res.destroy() : (res.writeHead(400, CORS), res.end()));
  const send = (code: number, body: unknown) => (res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,OPTIONS", "access-control-allow-headers": "content-type" }), res.end(JSON.stringify(body)));
  const id = /^\/s\/([0-9a-f]{32})$/.exec(req.url ?? "")?.[1];
  if (req.method === "OPTIONS") return send(204, null);
  if (!id) return send(404, { error: "not found" });
  if (req.method === "GET") return send(200, load(id));
  if (req.method !== "PUT") return send(405, { error: "method" });
  let body = "";
  req.on("data", (c) => (body += c, body.length > MAX && req.destroy()));
  req.on("end", () => {
    try {
      const { rev, blob } = JSON.parse(body);
      if (typeof blob !== "string" || !/^[0-9a-f]+$/.test(blob)) return send(400, { error: "blob" });
      const cur = load(id);
      if (rev !== cur.rev) return send(409, cur); // someone synced first: merge and retry
      writeFileSync(file(id), JSON.stringify({ rev: cur.rev + 1, blob }));
      send(200, { rev: cur.rev + 1 });
    } catch {
      send(400, { error: "json" });
    }
  });
});
if (process.argv[1]?.endsWith("relay.mts")) relay.listen(port, () => console.log(`relay on :${port}, storing ciphertext in ${dir}/`));
