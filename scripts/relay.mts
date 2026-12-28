// Sync relay: tsx scripts/relay.mts [port=8787] [dir=relay-data]
// Stores a space as one encrypted snapshot plus the encrypted deltas after it, each with a revision number. It can't read anything: no keys ever reach it.
// (The connector routes, /fwd and /hook, see what passes through them in transit: see that block.)
// HTTP on Hono (docs/reference/relay-openapi.yaml describes every route). Per-IP rate limit; RELAY_RATE = requests a minute (default 600); behind a proxy set RELAY_TRUST_PROXY=<hops> (below).
import { promises as dns } from "node:dns";
import { join } from "node:path";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { type HttpBindings, createAdaptorServer } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Agent as HttpsAgent } from "node:https";
import { createRequire } from "node:module";
import { Hono, type Context } from "hono";
import ipaddr from "ipaddr.js";
import { cors } from "hono/cors";
import { rateLimiter } from "hono-rate-limiter";
import { Agent, fetch as pinnedFetch } from "undici";
import { BUILT_INS as CONNECTORS } from "@utopia/runtime/builtins";
import { blockedAddress, fwdRefusal } from "@utopia/runtime/connector";
import { type Format, type Published, mime, render, served } from "@utopia/sync/feed";
import { lockOf, sealTo } from "@utopia/net/hookbox";
import { shaHex } from "@utopia/util/hash";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { type Device, type Transport, apnsTransport, deliver, fcmTransport, webTransport } from "@utopia/net/push";
import { agentGate, dispatch, type Deps, type Event, type Job, type Outcome } from "@utopia/runtime/jobs";
import { bgDeps, bgJob } from "@utopia/ai/bgAgent";
import { audit } from "@utopia/runtime/safety";
import { workspaces } from "@utopia/runtime/perms";

const port = Number(process.argv[2] ?? 8787), dir = process.env.RELAY_DIR ?? process.argv[3] ?? "relay-data", MAX = 8 << 20;
mkdirSync(dir, { recursive: true });
const file = (id: string) => `${dir}/${id}.json`;

/** A refusal the relay answers with: 500 when a stored file can't be read, 507 when it is full. Never carries stored content. */
class Refuse extends Error { constructor(msg: string, readonly status: number) { super(msg); } }
/** A stored JSON file: null only when it doesn't exist. Any other failure (unreadable, corrupt) is a 500, so a space is never taken for empty and overwritten. */
function read<T>(path: string, what: string, id = ""): T | null {
  let text: string;
  try { text = readFileSync(path, "utf8"); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    say("error", "unreadable", { what, code: (e as NodeJS.ErrnoException).code });
    throw new Refuse(`can't read this ${what}`, 500);
  }
  try { return JSON.parse(text); } catch {
    say("error", "corrupt", { what });
    throw new Refuse(`this ${what} is unreadable`, 500);
  }
}
// A space is { rev, blob } (the newest blob) and, once a device sent a delta, { snap, deltas }: the last full snapshot and what was added since,
// each sealed under the revision it was written for (sync.ts: syncLog). A write replaces the whole file atomically (temp file, rename).
type Part = { rev: number; blob: string };
type Space = { rev: number; blob?: string; snap?: Part; deltas?: Part[] };
const load = (id: string): Space => read<Space>(file(id), "space", id) ?? { rev: 0 };
const store = (id: string, v: Space) => put(file(id), JSON.stringify(v));
const DELTAS = 200; // most deltas kept before a device must send a snapshot again

// Quotas, so a flood of new ids can't fill the disk: RELAY_MAX_SPACES stored files (sync spaces, hooks and published pages) and RELAY_MAX_BYTES of stored data in all. Reads and
// shrinking writes always work; nothing is ever expired or deleted to make room.
const MAX_SPACES = Number(process.env.RELAY_MAX_SPACES ?? 10_000), MAX_BYTES = Number(process.env.RELAY_MAX_BYTES ?? 2 * 1024 ** 3);
const sizeOf = (p: string) => { try { const s = statSync(p); return s.isFile() ? s.size : 0; } catch { return 0; } }; // a directory's own size (4096 on Linux) is not stored data
const stored = (d: string) => { try { return readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => `${d}/${f}`); } catch { return []; } };
/** Writes a file atomically (a temp file, then a rename: a crash leaves the old file whole), after the quota check. */
// Running totals, counted once from disk on the first write after start and kept by put/drop, so a write never lists the whole store.
let usage: { bytes: number; spaces: number } | undefined;
const counted = () => { if (!usage) { const all = [dir, `${dir}/hooks`, `${dir}/pub`, `${dir}/push`].flatMap(stored); usage = { bytes: all.reduce((t, f) => t + sizeOf(f), 0), spaces: all.length }; } return usage; };
function put(path: string, data: string) {
  const was = sizeOf(path), n = Buffer.byteLength(data), u = counted(), fresh = !existsSync(path);
  if (fresh && u.spaces >= MAX_SPACES) throw new Refuse("this relay has reached its limit of stored spaces, hooks and pages", 507);
  if (n > was && u.bytes - was + n > MAX_BYTES) throw new Refuse("this relay's storage is full", 507);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
  u.bytes += n - was;
  if (fresh) u.spaces++;
}
/** Removes a stored file and takes it off the running total. */
const drop = (path: string) => { if (usage) { usage.bytes -= sizeOf(path); if (existsSync(path)) usage.spaces--; } rmSync(path, { force: true }); };
const HEX64 = /^[0-9a-f]{64}$/;

// --- Connectors (docs/design/connectors.md), apart from sync ---
// POST /fwd: one connector call passed on to that connector's own service, the answer streamed back (for services that refuse
// browsers). Sees the call in transit; never logs or stores headers or bodies. RELAY_FWD=builtin (the default) keeps it to the
// built-in connectors' services; =on also lets a connector's own base through, but only to public addresses (every address the name
// resolves to is checked and the connection goes to a checked one, so DNS can't switch it); =off turns it off. Redirects are never followed. /hook/<id>: webhooks. PUT registers (the device sends the hash of its drain key), POST
// queues what a service posts, sealed to the id (a public key) so only the device opens it, GET with x-hook-key drains it.
const FWD = process.env.RELAY_FWD ?? "builtin", CAP = 1_000_000, HOOK_CAP = 16_384, HOOK_Q = 50, HOOK_TTL = 3 * 864e5;
const BUILTIN = [...new Set(Object.values(CONNECTORS).filter((c) => c.base !== "ask").map((c) => new URL(c.base).origin))];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"], DROP = new Set(["host", "connection", "content-length", "transfer-encoding", "cookie", "origin", "referer", "keep-alive", "upgrade", "te", "trailer", "proxy-authorization"]);
const NOT_PUBLIC = "not a public host";
/** undici's connect.lookup: resolves every address, refuses the name if any is not public, and hands back only checked ones (the socket opens to one of them). */
const publicOnly = (host: string, o: { all?: boolean }, cb: (e: Error | null, a?: unknown, f?: number) => void) =>
  dns.lookup(host, { all: true }).then((as) => {
    if (!as.length || as.some((a) => blockedAddress(a.address))) return cb(new Error(NOT_PUBLIC));
    return o.all ? cb(null, as) : cb(null, as[0].address, as[0].family);
  }, cb);
const guarded = new Agent({ connect: { lookup: publicOnly as never } });
type Hook = { lock: string; q: { at: number; box: string }[] };
const hookFile = (id: string) => `${dir}/hooks/${id}.json`;
const loadHook = (id: string) => read<Hook>(hookFile(id), "hook");

/** The request body as text, or null past `max` bytes (the stream is cut there, so a huge body is never read whole). */
async function bodyOf(req: Request, max: number): Promise<string | null> {
  if (!req.body) return "";
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const c of req.body as unknown as AsyncIterable<Uint8Array>) {
    if ((n += c.length) > max) return null;
    parts.push(c);
  }
  return Buffer.concat(parts).toString("utf8");
}

/** A JSON answer; `why` goes in x-relay-error, which is how a device tells one refusal from another. */
const reply = (c: Context, code: number, body: unknown = {}, why?: string) => c.json(body, code as 200, why ? { "x-relay-error": why } : {});

async function forward(c: Context) {
  if (c.req.method !== "POST") return reply(c, 405, { error: "method" });
  if (FWD === "off") return reply(c, 403, {}, "forwarding is off on this relay");
  let e: { url?: unknown; base?: unknown; method?: unknown; headers?: unknown; body?: unknown };
  try {
    e = JSON.parse((await bodyOf(c.req.raw, 2 * CAP)) ?? "");
  } catch {
    return reply(c, 400, {}, "not a call");
  }
  if (typeof e.url !== "string" || typeof e.base !== "string") return reply(c, 400, {}, "not a call");
  const no = fwdRefusal(e.url, e.base, BUILTIN) || (FWD === "builtin" && !BUILTIN.includes(new URL(e.url).origin) ? "only built-in connectors here" : "");
  if (no) return reply(c, 403, {}, no);
  const method = METHODS.includes(String(e.method)) ? String(e.method) : "GET";
  const headers = Object.fromEntries(Object.entries(e.headers && typeof e.headers === "object" ? e.headers : {}).filter(([k, v]) => typeof v === "string" && !DROP.has(k.toLowerCase())));
  let r: Response;
  try {
    const init = { method, headers, body: method === "GET" || typeof e.body !== "string" ? undefined : e.body, redirect: "manual" as const, signal: AbortSignal.timeout(15_000) };
    r = BUILTIN.includes(new URL(e.url).origin) ? await fetch(e.url, init) : ((await pinnedFetch(e.url, { ...init, dispatcher: guarded })) as unknown as Response);
  } catch (err) {
    const refused = (err as { cause?: Error })?.cause?.message === NOT_PUBLIC;
    return reply(c, refused ? 403 : 502, {}, refused ? NOT_PUBLIC : "couldn't reach the service");
  }
  const pass = Object.fromEntries(["mcp-session-id", "www-authenticate"].flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)!]] : []))); // an MCP session, and where to sign in
  // too big: the socket is dropped mid-answer, so the device's call fails (a stream error before the head would come back as a 500)
  const sock = (c.env as HttpBindings).outgoing;
  let n = 0;
  const cut = new TransformStream<Uint8Array, Uint8Array>({ transform(ch, ctl) { if ((n += ch.length) > CAP) { sock.destroy(); ctl.terminate(); } else ctl.enqueue(ch); } });
  return new Response(r.body?.pipeThrough(cut) ?? null, { status: r.status, headers: { ...pass, "content-type": r.headers.get("content-type") ?? "application/octet-stream" } });
}

async function hookRoute(c: Context, id: string) {
  const req = c.req.raw;
  const now = () => Date.now(), queue = (h?: Hook | null) => (h?.q ?? []).filter((x) => now() - x.at < HOOK_TTL);
  if (req.method === "PUT") {
    let lock: unknown;
    try { lock = (JSON.parse((await bodyOf(req, 1024)) ?? "{}") as { lock?: unknown }).lock; } catch { return reply(c, 400, { error: "lock" }); }
    const h = loadHook(id), q = queue(h);
    if (typeof lock !== "string" || !HEX64.test(lock)) return reply(c, 400, { error: "lock" });
    if (h && h.lock !== lock) return reply(c, 409, { error: "taken" });
    mkdirSync(`${dir}/hooks`, { recursive: true });
    put(hookFile(id), JSON.stringify({ lock, q }));
    return reply(c, 200, { ok: true });
  }
  if (!loadHook(id)) return reply(c, 404, { error: "no such hook" });
  if (req.method === "POST") {
    const body = await bodyOf(req, HOOK_CAP);
    if (body === null) return reply(c, 413, { error: "too big" });
    // read again after the body arrives: from here to the write nothing awaits, so two posts can't overwrite each other's item
    const h = loadHook(id);
    if (!h) return reply(c, 404, { error: "no such hook" });
    const q = queue(h);
    if (q.length >= HOOK_Q) return reply(c, 429, { error: "queue full" });
    put(hookFile(id), JSON.stringify({ lock: h.lock, q: [...q, { at: now(), box: sealTo(id, body) }] }));
    return reply(c, 202, { ok: true });
  }
  if (req.method !== "GET" && req.method !== "DELETE") return reply(c, 405, { error: "method" });
  const owns = (x: Hook) => lockOf(String(req.headers.get("x-hook-key") ?? "")) === x.lock;
  if (!owns(loadHook(id)!)) return reply(c, 403, { error: "key" });
  if (req.method === "DELETE") { // the device recorded these: { ids } (sha256 of each box)
    let ids: unknown;
    try { ids = (JSON.parse((await bodyOf(req, 8192)) ?? "") as { ids?: unknown }).ids; } catch { /* refused below */ }
    if (!Array.isArray(ids)) return reply(c, 400, { error: "ids" });
    const h = loadHook(id)!; // read again after the body arrives, as for a post
    put(hookFile(id), JSON.stringify({ lock: h.lock, q: queue(h).filter((x) => !ids.includes(shaHex(utf8ToBytes(x.box)))) }));
    return reply(c, 200, { ok: true });
  }
  // ?keep=1: the items stay until the device acknowledges them, so a lost answer loses nothing. Without it (devices from before this) they go now.
  const h = loadHook(id)!, q = queue(h), keep = c.req.query("keep") === "1";
  if (!keep) put(hookFile(id), JSON.stringify({ lock: h.lock, q: [] }));
  return reply(c, 200, { items: q.map((x) => x.box), ...(keep && { keep, at: q.map((x) => x.at) }) }); // at: when each arrived
}
// --- end connectors ---

// --- Push (packages/net/push.ts, ADR 0069) ---
// /push/<hook id>: PUT { lock, subs, quiet? } registers the device's Web Push / APNs / FCM subscriptions (lock = sha256 of its key, as hooks). POST { box, urgent? }
// forwards a box the sender already sealed to the id: the relay holds ciphertext only. Gone subscriptions are pruned; quiet hours hold a push. Web Push uses VAPID keys the
// relay makes itself on first use (GET /push/vapid); APNs and FCM only when RELAY_PUSH_APNS / RELAY_PUSH_FCM (JSON, values may be $secret:NAME = an environment variable) are set.
const webpush = createRequire(import.meta.url)("web-push") as { generateVAPIDKeys(): { publicKey: string; privateKey: string }; sendNotification(s: object, p: string, o: object): Promise<{ statusCode: number }> };
type PushRec = { lock: string; dev: Device };
const pushFile = (id: string) => `${dir}/push/${id}.json`;
const vapid = () => {
  const f = `${dir}/push/vapid.json`;
  let v = read<{ publicKey: string; privateKey: string }>(f, "vapid");
  if (!v) { mkdirSync(`${dir}/push`, { recursive: true }); v = webpush.generateVAPIDKeys(); put(f, JSON.stringify(v)); }
  return v!;
};
const pushEnv = (n: string) => process.env[n];
function pushSenders() {
  const out: { web?: Transport; apns?: Transport; fcm?: Transport } = { web: webTransport((s, p) => webpush.sendNotification(s, p, { vapidDetails: { subject: process.env.RELAY_PUSH_SUBJECT ?? "mailto:relay@localhost", publicKey: vapid().publicKey, privateKey: vapid().privateKey }, TTL: 3600, agent: publicAgent })) };
  try {
    if (process.env.RELAY_PUSH_APNS) out.apns = apnsTransport(JSON.parse(process.env.RELAY_PUSH_APNS), pushEnv, (u, i) => pinnedFetch(u as string, { ...(i as object), dispatcher: new Agent({ allowH2: true }) }) as unknown as Promise<Response>);
    if (process.env.RELAY_PUSH_FCM) out.fcm = fcmTransport(JSON.parse(process.env.RELAY_PUSH_FCM), pushEnv, fetch);
  } catch { /* a bad credential config leaves that service off; web still works */ }
  return out;
}
/** https to a public host name: the relay posts to it, so it is no way into the relay's own network (the lookup is checked again when it connects). */
const publicUrl = (u: string) => { try { return !fwdRefusal(u, new URL(u).origin, []); } catch { return false; } };
const publicAgent = new HttpsAgent({ lookup: publicOnly as never });
const goodSub = (s: unknown) => { const x = s as Record<string, unknown>; return x?.kind === "web" ? typeof x.endpoint === "string" && publicUrl(x.endpoint) && typeof (x.keys as Record<string, unknown>)?.p256dh === "string" && typeof (x.keys as Record<string, unknown>)?.auth === "string" : (x?.kind === "apns" || x?.kind === "fcm") && typeof x.token === "string" && x.token.length < 512; };
/** Takes the dead addresses out of the record as it is now: the device may have registered again while this was sent. */
function dropGone(id: string, had: PushRec, alive: unknown[]) {
  const same = (l: unknown[]) => new Set(l.map((s) => JSON.stringify(s))), left = same(alive), was = same(had.dev.subs), now = read<PushRec>(pushFile(id), "push") ?? had;
  put(pushFile(id), JSON.stringify({ ...now, dev: { ...now.dev, subs: now.dev.subs.filter((s) => left.has(JSON.stringify(s)) || !was.has(JSON.stringify(s))) } }));
}
async function pushRoute(c: Context, id: string) {
  const req = c.req.raw;
  let b: { lock?: unknown; subs?: unknown; quiet?: unknown; box?: unknown; urgent?: unknown };
  if (req.method === "PUT" || req.method === "POST") { try { b = JSON.parse((await bodyOf(req, 64 << 10)) ?? "{}"); } catch { return reply(c, 400, { error: "json" }); } } else return reply(c, 405, { error: "method" });
  const had = read<PushRec>(pushFile(id), "push");
  if (req.method === "PUT") {
    const q = b.quiet as { from?: unknown; to?: unknown; tz?: unknown } | undefined;
    if (typeof b.lock !== "string" || !HEX64.test(b.lock) || !Array.isArray(b.subs) || b.subs.length > 20 || !b.subs.every(goodSub)) return reply(c, 400, { error: "subs" });
    if (q && !(Number.isInteger(q.from) && Number.isInteger(q.to) && (q.tz === undefined || Number.isInteger(q.tz)))) return reply(c, 400, { error: "quiet" });
    if (had && had.lock !== b.lock) return reply(c, 409, { error: "taken" });
    mkdirSync(`${dir}/push`, { recursive: true });
    put(pushFile(id), JSON.stringify({ lock: b.lock, dev: { subs: b.subs, ...(q && { quiet: q }) } }));
    return reply(c, 200, { ok: true });
  }
  if (!had) return reply(c, 404, { error: "no such device" });
  if (typeof b.box !== "string" || !/^[0-9a-f]{120,}$/.test(b.box) || b.box.length > 8192) return reply(c, 400, { error: "box" });
  const r = await deliver(had.dev, b.box, pushSenders(), { urgent: b.urgent === true });
  if (r.pruned) dropGone(id, had, r.device.subs);
  return reply(c, 200, { sent: r.sent, pruned: r.pruned, ...(r.skipped && { skipped: r.skipped }) });
}
// --- end push ---

// --- Published data (docs/design/publish.md), read-only and outward ---
// /p/<id> and /p/<id>.<rss|ics|json>: a list the device chose to publish. GET is public and unauthenticated (the whole point is a
// shareable link); it serves only a format the owner turned on. PUT { lock, pub } creates or replaces it (lock = sha256 of the
// owner's key, like hooks); DELETE with x-pub-key revokes the whole link. The relay stores the pushed Published payload as-is; it
// never reads into an app and nothing flows back. RELAY_PUB=off turns publishing off on this relay.
const PUB = process.env.RELAY_PUB ?? "on", PUB_CAP = 2 << 20;
type Pub = { lock: string; pub: Published };
const pubFile = (id: string) => `${dir}/pub/${id}.json`;
const loadPub = (id: string) => read<Pub>(pubFile(id), "page");

async function publishRoute(c: Context, id: string, ext: string) {
  const req = c.req.raw;
  if (PUB === "off") return reply(c, 403, {}, "publishing is off on this relay");
  if (req.method === "PUT") {
    let e: { lock?: unknown; pub?: unknown };
    try { e = JSON.parse((await bodyOf(req, PUB_CAP)) ?? ""); } catch { return reply(c, 400, {}, "not json"); }
    if (typeof e.lock !== "string" || !HEX64.test(e.lock)) return reply(c, 400, { error: "lock" });
    const pub = e.pub as Published | undefined;
    if (!pub || typeof pub.title !== "string" || !Array.isArray(pub.items) || typeof pub.formats !== "object") return reply(c, 400, { error: "payload" });
    const had = loadPub(id);
    if (had && had.lock !== e.lock) return reply(c, 409, { error: "taken" }); // someone else owns this id (astronomically unlikely)
    mkdirSync(`${dir}/pub`, { recursive: true });
    put(pubFile(id), JSON.stringify({ lock: e.lock, pub }));
    return reply(c, 200, { ok: true });
  }
  if (req.method === "DELETE") {
    const had = loadPub(id);
    if (!had) return reply(c, 404, { error: "no such page" });
    if (lockOf(String(req.headers.get("x-pub-key") ?? "")) !== had.lock) return reply(c, 403, { error: "key" });
    drop(pubFile(id));
    return reply(c, 200, { ok: true });
  }
  if (req.method !== "GET") return reply(c, 405, { error: "method" });
  const had = loadPub(id), fmt = (ext || "page") as Format;
  if (!had || !served(had.pub, fmt)) return reply(c, 404, { error: "not published" });
  const self = `${req.headers.get("x-forwarded-proto") ?? "https"}://${req.headers.get("host") ?? ""}/p/${id}`;
  return c.body(render(had.pub, fmt, self), 200, { "content-type": mime[fmt], "last-modified": new Date(had.pub.updated).toUTCString() });
}
// --- end published data ---

const app = new Hono();
// Logs are one JSON line each with a level; a space's id, a hook key or any body never appears (the route is named by its group). RELAY_LOG=debug adds a line per request.
const say = (level: "info" | "warn" | "error" | "debug", msg: string, f: Record<string, unknown> = {}) => { if (level !== "debug" || process.env.RELAY_LOG === "debug") console.log(JSON.stringify({ t: new Date().toISOString(), level, msg, ...f })); };
const group = (p: string) => (p === "/health" || p === "/metrics" || p === "/fwd" ? p : `/${p.split("/")[1] ?? ""}`);
const counts = new Map<string, number>(); // "route status" -> requests, and the bytes written; counts only, never an id
const bump = (k: string, n = 1) => counts.set(k, (counts.get(k) ?? 0) + n);
app.use("*", async (c, next) => {
  const t0 = Date.now();
  await next();
  const g = group(c.req.path), st = c.res.status;
  bump(`requests{route="${g}",status="${st}"}`);
  if (c.req.method === "PUT" && st < 300) bump("bytes_written_total", Number(c.req.header("content-length") ?? 0));
  say(st >= 500 ? "error" : st === 429 ? "warn" : "debug", "request", { method: c.req.method, route: g, status: st, ms: Date.now() - t0 });
});
// RELAY_ORIGINS="https://a.example,https://b.example" limits browsers to those pages (default: any, which is what the hosted web app needs).
const origins = (process.env.RELAY_ORIGINS ?? "").split(",").map((o: string) => o.trim()).filter(Boolean);
app.use("*", cors({ origin: origins.length ? (o: string) => (origins.includes(o) ? o : "") : "*", allowMethods: ["GET", "PUT", "POST", "DELETE", "OPTIONS"], allowHeaders: ["content-type", "x-hook-key", "x-pub-key"], exposeHeaders: ["date", "x-relay-error", "mcp-session-id", "www-authenticate"] }));
// RELAY_TRUST_PROXY=<n> (default 0: off) behind n proxies you run: the client is the nth address from the right of X-Forwarded-For
// (what your outermost proxy saw; anything further left is the caller's to forge). Off, or too short or not an address: the socket's own.
const HOPS = Math.max(0, Math.floor(Number(process.env.RELAY_TRUST_PROXY ?? 0)) || 0);
const clientKey = (c: Context) => {
  const hops = (c.req.header("x-forwarded-for") ?? "").split(",").map((x) => x.trim()), seen = hops[hops.length - HOPS];
  return (HOPS && seen && ipaddr.isValid(seen) ? seen : getConnInfo(c).remote.address) ?? "unknown";
};
// Per-IP rate limit on every route but /health (a probe must not be throttled). Memory store: one relay process. After CORS, so a 429 still carries it.
app.use("*", rateLimiter({
  windowMs: 60_000, limit: Number(process.env.RELAY_RATE ?? 600), standardHeaders: "draft-7",
  keyGenerator: clientKey, statusCode: 429, message: { error: "rate limit" },
  skip: (c) => c.req.path === "/health" || c.req.path === "/metrics",
}));

// `fwd`: /fwd can answer here, so the app offers "Send through my relay" (by default only built-in connectors are passed on, and there may be none).
const forwards = FWD === "on" || (FWD === "builtin" && BUILTIN.length > 0);
app.get("/health", (c) => c.json({ ok: true, ...(forwards && { fwd: true }) }));
app.get("/metrics", (c) => c.text(`${[...counts].map(([k, v]) => `utopia_relay_${k} ${v}`).join("\n")}\n`, 200, { "content-type": "text/plain; version=0.0.4" })); // Prometheus text: counts and bytes, no space ids
// --- Live play (docs/decisions/0032-play-together-live.md): a mailbox that only introduces devices ---
// PUT /signal/<room> makes (or keeps alive) a room; POST /signal/<room>/<box> leaves a sealed letter { from, blob }; GET /signal/<room>/<box>?after=N&wait=ms hands over the letters after N
// (and forgets the ones up to N), waiting up to `wait` for one. Memory only, never written to disk; a room goes after 15 minutes idle or 2 hours. Everything in a letter is sealed to a key
// the relay doesn't have (the room id is a hash of the pairing code), so the relay sees only who wrote to whom and when. RELAY_MAX_SIGNAL caps the rooms (default 1000),
// RELAY_MAX_SIGNAL_BYTES all letters together (default 64 MB).
type Letter = { n: number; from: string; blob: string };
type Box = { n: number; q: Letter[]; wake: Set<() => void> };
const SIG_ROOMS = Number(process.env.RELAY_MAX_SIGNAL ?? 1000), SIG_IDLE = 15 * 60_000, SIG_LIFE = 2 * 3_600_000, SIG_BOXES = 16, SIG_Q = 64, SIG_BLOB = 16_384, SIG_WAIT = 25_000, SIG_BYTES = Number(process.env.RELAY_MAX_SIGNAL_BYTES ?? 64 << 20);
const signal = new Map<string, { born: number; seen: number; boxes: Map<string, Box> }>();
let mailed = 0; // the size of every letter held
const weigh = (q: Letter[]) => q.reduce((n, l) => n + l.blob.length, 0);
const sweep = () => { const now = Date.now(); for (const [id, r] of signal) if (now - r.seen > SIG_IDLE || now - r.born > SIG_LIFE) { r.boxes.forEach((b) => { mailed -= weigh(b.q); b.wake.forEach((w) => w()); }); signal.delete(id); } };
const BOX = /^(h|[0-9a-f]{16})$/;
const boxOf = (r: { boxes: Map<string, Box> }, id: string) => r.boxes.get(id) ?? (r.boxes.size < SIG_BOXES ? r.boxes.set(id, { n: 0, q: [], wake: new Set() }).get(id)! : null);
app.put("/signal/:room{[0-9a-f]{32}}", (c) => {
  sweep();
  const id = c.req.param("room"), r = signal.get(id);
  if (r) r.seen = Date.now();
  else if (signal.size >= SIG_ROOMS) return reply(c, 507, { error: "busy" }, "this relay has too many live games right now");
  else signal.set(id, { born: Date.now(), seen: Date.now(), boxes: new Map() });
  return reply(c, 200, { ok: true });
});
app.post("/signal/:room{[0-9a-f]{32}}/:box{(h|[0-9a-f]{16})}", async (c) => {
  const body = await bodyOf(c.req.raw, SIG_BLOB + 256);
  sweep(); // after the wait for the body: a room gone meanwhile takes no letter
  const r = signal.get(c.req.param("room"));
  if (!r) return reply(c, 404, { error: "no such room" }, "no such room");
  if (body === null) return reply(c, 413, { error: "too big" });
  let e: { from?: unknown; blob?: unknown };
  try { e = JSON.parse(body ?? ""); } catch { return reply(c, 400, { error: "not json" }); }
  if (typeof e.from !== "string" || !BOX.test(e.from) || typeof e.blob !== "string" || !/^[0-9a-f]+$/.test(e.blob)) return reply(c, 400, { error: "letter" });
  if (e.blob.length > SIG_BLOB) return reply(c, 413, { error: "too big" });
  const b = boxOf(r, c.req.param("box"));
  if (!b) return reply(c, 429, { error: "room full" }, "this room has too many mailboxes");
  if (b.q.length >= SIG_Q) return reply(c, 429, { error: "mailbox full" }, "this mailbox is full");
  if (mailed + e.blob.length > SIG_BYTES) return reply(c, 507, { error: "busy" }, "this relay holds too many letters right now");
  mailed += e.blob.length;
  r.seen = Date.now();
  b.q.push({ n: ++b.n, from: e.from, blob: e.blob });
  b.wake.forEach((w) => w());
  return reply(c, 200, { n: b.n });
});
app.get("/signal/:room{[0-9a-f]{32}}/:box{(h|[0-9a-f]{16})}", async (c) => {
  sweep();
  const r = signal.get(c.req.param("room"));
  if (!r) return reply(c, 404, { error: "no such room" }, "no such room");
  const seen = Math.max(0, Math.floor(Number(c.req.query("after"))) || 0), wait = Math.min(SIG_WAIT, Math.max(0, Number(c.req.query("wait")) || 0)), b = boxOf(r, c.req.param("box"));
  if (!b) return reply(c, 429, { error: "room full" }, "this room has too many mailboxes");
  const after = seen > b.n ? 0 : seen; // read in an earlier room of this name: a room made anew numbers from 1
  mailed -= weigh(b.q);
  b.q = b.q.filter((l) => l.n > after);
  mailed += weigh(b.q);
  if (!b.q.length && wait) await new Promise<void>((done) => { const w = () => (clearTimeout(t), b.wake.delete(w), done()), t = setTimeout(w, wait); b.wake.add(w); c.req.raw.signal?.addEventListener("abort", w); });
  r.seen = Date.now();
  return reply(c, 200, { msgs: b.q.filter((l) => l.n > after) });
});
// --- end live play ---

// --- Server jobs (ADR 0065, ADR 0069), opt-in and self-host: RELAY_JOBS=<file> lists the jobs ([{id, app, trigger, code|steps, server: true}]). POST /job/<id> is a webhook
// trigger for that job (its signing secret is the env var RELAY_SECRET_<NAME>); time triggers are offered each minute. A firing is claimed before it runs (survives a restart),
// goes through the agent gate, and secrets are scrubbed from the answer. The relay offers no capabilities of its own: a job's `code` runs in the sandbox and may fetchWith a secret. ---
const jobsFile = () => process.env.RELAY_JOBS, jobsState = () => join(dir, "jobs-state.json");
const readJobs = (): AgentJob[] => { try { const j = JSON.parse(readFileSync(jobsFile()!, "utf8")); return Array.isArray(j) ? j : []; } catch { return []; } };
/** A small map in one file, read again at each use: a webhook and a timed pass at once never write back each other's older copy. */
const fileMap = (path: string, what: string) => {
  const all = () => read<Record<string, string>>(path, what) ?? {};
  all(); // a damaged one stops here, before anything runs
  return { get: (k: string) => all()[k] ?? null, set: (k: string, v: string | undefined) => put(path, JSON.stringify({ ...all(), [k]: v })) };
};
const jobDeps = (): Deps => {
  return {
    store: fileMap(jobsState(), "job state"),
    exec: async (cap) => ({ ok: false, text: `this relay runs no capability (${cap}) of its own` }),
    secrets: (n) => process.env[`RELAY_SECRET_${n}`], log: (l) => say("info", "job", { line: l }), gate: agentGate,
  };
};
// A job with `agent: {name, grants, callsPerDay?, paused?}` is a background agent (AI1b, ADR 0065): it runs as that member of the relay's own workspace, so every step is checked against its
// grants and its daily budget, and a step that sends, deletes, pays, shares or publishes is parked in the approval inbox (agent-state.json here) instead of running. The relay's only
// capabilities are `web.get` and `web.post` {url, secret?}: https, public hosts, the secret added here. Both the held steps and the budget survive a restart.
type AgentJob = Job & { agent?: { name: string; grants: string[]; callsPerDay?: number; paused?: boolean } };
const RELAY_WS = "relay";
const stateShim = () => {
  if (typeof window !== "undefined") return;
  const m = fileMap(join(dir, "agent-state.json"), "agent state");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: m.get, setItem: m.set, removeItem: (k: string) => m.set(k, undefined) } });
};
const webExec = async (cap: string, args: unknown, d: Deps) => {
  const a = (args ?? {}) as { url?: string; secret?: string; body?: unknown };
  if (cap !== "web.get" && cap !== "web.post") return { ok: false, text: `this relay runs no capability (${cap}) of its own` };
  let u: URL; try { u = new URL(String(a.url)); } catch { return { ok: false, text: "not a web address" }; }
  const key = a.secret ? d.secrets?.(a.secret) : undefined;
  if (u.protocol !== "https:" || u.username || u.password) return { ok: false, text: "https only" };
  if (a.secret && !key) return { ok: false, text: `secret ${a.secret} isn't set` };
  try {
    const r = (await pinnedFetch(u, { method: cap === "web.post" ? "POST" : "GET", headers: key ? { authorization: `Bearer ${key}` } : {}, body: cap === "web.post" ? JSON.stringify(a.body ?? {}) : undefined, redirect: "manual", signal: AbortSignal.timeout(15_000), dispatcher: guarded })) as unknown as Response;
    const text = (await r.text()).slice(0, 20_000);
    return { ok: r.ok, text: key ? text.split(key).join("[secret]") : text };
  } catch { return { ok: false, text: "couldn't reach the service" }; }
};
/** Offers one event to jobs; an agent job runs inside its member's grants, budget and the inbox. */
export async function runJobs(jobs: AgentJob[], e: Event, deps: Deps = jobDeps(), exec: Deps["exec"] = (cap, args) => webExec(cap, args, deps)): Promise<Record<string, Outcome>> {
  const out: Record<string, Outcome> = {};
  for (const j of jobs) {
    if (!j.agent) { Object.assign(out, await dispatch([j], e, deps)); continue; }
    stateShim();
    const ws = workspaces.get(RELAY_WS) ?? { id: RELAY_WS, owner: "relay", groups: {}, people: {}, devices: {} }, id = `agent-${j.id}`, old = ws.agents?.[id];
    workspaces.set({ ...ws, agents: { ...ws.agents, [id]: { name: j.agent.name, key: old?.key ?? "", grants: j.agent.grants, ...(j.agent.callsPerDay !== undefined && { budget: { callsPerDay: j.agent.callsPerDay } }), ...(j.agent.paused && { paused: true }), at: old?.at ?? Date.now() } } });
    const a = { ws: RELAY_WS, agent: id, id: j.id, trigger: j.trigger, steps: j.steps ?? [] };
    const o = (await dispatch([{ ...bgJob(a), server: true }], e, bgDeps(a, { ...deps, exec: async (cap, args, caller) => { const r = await exec(cap, args, caller); audit({ who: `job:agent:${id}`, cap, ok: r.ok, ...(!r.ok && { why: r.text }) }); return r; } }) /* the budget counts what ran: no device gate here to record it */))[bgJob(a).id];
    if (o) out[j.id] = o;
  }
  return out;
}

app.post("/job/:id{[A-Za-z0-9_.-]{1,64}}", async (c) => {
  if (!jobsFile()) return reply(c, 404, { error: "not found" });
  const text = await bodyOf(c.req.raw, HOOK_CAP);
  if (text === null) return reply(c, 413, { error: "too big" });
  const jobs = readJobs().filter((j) => j.id === c.req.param("id") && j.server);
  if (!jobs.length) return reply(c, 404, { error: "not found" });
  return reply(c, 200, await runJobs(jobs, { kind: "webhook", text }));
});
if (jobsFile()) setInterval(() => { void runJobs(readJobs().filter((j) => j.server), { kind: "time", now: Date.now() }).catch((e: Error) => say("error", "jobs", { why: e.message })); }, 60_000).unref();

app.all("/fwd", forward);
app.get("/push/vapid", (c) => reply(c, 200, { key: vapid().publicKey }));
app.all("/push/:id{[0-9a-f]{64}}", (c) => pushRoute(c, c.req.param("id")));
app.all("/hook/:id{[0-9a-f]{64}}", (c) => hookRoute(c, c.req.param("id")));
app.all("/p/:file", (c): Response | Promise<Response> => {
  const p = /^([0-9a-f]{32})(?:\.(rss|ics|json))?$/.exec(c.req.param("file"));
  if (!p) return reply(c, 404, { error: "not found" });
  return publishRoute(c, p[1], p[2] ?? "").catch((e) => { if (e instanceof Refuse) throw e; return c.body(null, 400); });
});
app.all("/s/:id{[0-9a-f]{32}}", async (c) => {
  const id = c.req.param("id");
  if (c.req.method === "GET") {
    const cur = load(id), since = Number(c.req.query("since")), snap = cur.snap ?? (cur.blob ? { rev: cur.rev, blob: cur.blob } : undefined);
    if (!cur.blob || !snap) return reply(c, 200, cur);
    const size = snap.blob.length, deltas = cur.deltas ?? []; // size and limit: a device warns before a write would be refused
    if (!Number.isInteger(since) || since < 0) return reply(c, 200, { rev: cur.rev, blob: cur.blob, size, limit: MAX });
    // ?since=N: what a device at revision N lacks: the snapshot too if N is before it, then the deltas after
    return reply(c, 200, { rev: cur.rev, ...(since < snap.rev && { snap }), deltas: deltas.filter((d) => d.rev > Math.max(since, snap.rev)), size, limit: MAX, n: deltas.length, bytes: deltas.reduce((n, d) => n + d.blob.length, 0) });
  }
  if (c.req.method !== "PUT") return reply(c, 405, { error: "method" });
  const body = await bodyOf(c.req.raw, MAX);
  if (body === null) return reply(c, 413, { error: "too big" });
  let rev: unknown, blob: unknown, delta: unknown;
  try {
    ({ rev, blob, delta } = JSON.parse(body));
  } catch {
    return reply(c, 400, { error: "json" });
  }
  if (typeof blob !== "string" || !/^[0-9a-f]+$/.test(blob)) return reply(c, 400, { error: "blob" });
  const cur = load(id); // an unreadable space is a 500, never an empty one to overwrite
  if (rev !== cur.rev) return reply(c, 409, { rev: cur.rev, blob: cur.blob }); // someone synced first: pull again (?since=) and retry
  const next = cur.rev + 1;
  if (delta === true) { // appended to the snapshot; too many or too big, or nothing to append to: the device sends a snapshot instead
    const had = cur.deltas ?? [], snap = cur.snap ?? (cur.blob ? { rev: cur.rev, blob: cur.blob } : undefined);
    if (!snap || had.length >= DELTAS || had.reduce((n, d) => n + d.blob.length, 0) + blob.length > MAX) return reply(c, 413, { error: "compact" });
    store(id, { rev: next, blob, snap, deltas: [...had, { rev: next, blob }] });
  } else store(id, { rev: next, blob }); // a snapshot: replaces the deltas
  return reply(c, 200, { rev: next });
});
app.onError((e, c) => {
  if (e instanceof Refuse) return reply(c, e.status, { error: e.message }, e.message);
  say("error", "internal", { name: e.name });
  return reply(c, 500, { error: "internal" });
});
app.notFound((c) => reply(c, 404, { error: "not found" }));

export const relay = createAdaptorServer({ fetch: app.fetch });
export const routes = app.routes; // test/relay-protocol.test.ts holds docs/reference/relay-openapi.yaml to these
if (process.argv[1]?.endsWith("relay.mts")) relay.listen(port, () => say("info", "listening", { port, dir }));
