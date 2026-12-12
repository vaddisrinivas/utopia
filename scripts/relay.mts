// Sync relay: tsx scripts/relay.mts [port=8787] [dir=relay-data]
// Stores one encrypted blob per space with a revision number. It can't read anything: no keys ever reach it.
// (The connector routes, /fwd and /hook, see what passes through them in transit: see that block.)
// HTTP on Hono (docs/reference/relay-openapi.yaml describes every route). Per-IP rate limit; RELAY_RATE = requests a minute (default 600).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { type HttpBindings, createAdaptorServer } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { rateLimiter } from "hono-rate-limiter";
import { CONNECTORS } from "../packages/connectors";
import { fwdRefusal } from "../src/utopia/connector";
import { type Format, type Published, mime, render, served } from "../src/utopia/feed";
import { lockOf, sealTo } from "../packages/runner/hookbox";

const port = Number(process.argv[2] ?? 8787), dir = process.env.RELAY_DIR ?? process.argv[3] ?? "relay-data", MAX = 8 << 20;
mkdirSync(dir, { recursive: true });
const file = (id: string) => `${dir}/${id}.json`;
const load = (id: string) => { try { return JSON.parse(readFileSync(file(id), "utf8")); } catch { return { rev: 0 }; } };
const HEX64 = /^[0-9a-f]{64}$/;

// --- Connectors (docs/design/connectors.md), apart from sync ---
// POST /fwd: one connector call passed on to that connector's own service, the answer streamed back (for services that refuse
// browsers). Sees the call in transit; never logs or stores headers or bodies. RELAY_FWD=off turns it off, =builtin keeps it to
// the built-in connectors' services. /hook/<id>: webhooks. PUT registers (the device sends the hash of its drain key), POST
// queues what a service posts, sealed to the id (a public key) so only the device opens it, GET with x-hook-key drains it.
const FWD = process.env.RELAY_FWD ?? "on", CAP = 1_000_000, HOOK_CAP = 16_384, HOOK_Q = 50, HOOK_TTL = 3 * 864e5;
const BUILTIN = [...new Set(Object.values(CONNECTORS).filter((c) => c.base !== "ask").map((c) => new URL(c.base).origin))];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"], DROP = new Set(["host", "connection", "content-length", "transfer-encoding", "cookie", "origin", "referer", "keep-alive", "upgrade", "te", "trailer", "proxy-authorization"]);
type Hook = { lock: string; q: { at: number; box: string }[] };
const hookFile = (id: string) => `${dir}/hooks/${id}.json`;
const loadHook = (id: string): Hook | null => { try { return JSON.parse(readFileSync(hookFile(id), "utf8")); } catch { return null; } };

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
    r = await fetch(e.url, { method, headers, body: method === "GET" || typeof e.body !== "string" ? undefined : e.body, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  } catch {
    return reply(c, 502, {}, "couldn't reach the service");
  }
  const pass = Object.fromEntries(["mcp-session-id", "www-authenticate"].flatMap((k) => (r.headers.get(k) ? [[k, r.headers.get(k)!]] : []))); // an MCP session, and where to sign in
  // too big: the socket is dropped mid-answer, so the device's call fails (a stream error before the head would come back as a 500)
  const sock = (c.env as HttpBindings).outgoing;
  let n = 0;
  const cut = new TransformStream<Uint8Array, Uint8Array>({ transform(ch, ctl) { if ((n += ch.length) > CAP) { sock.destroy(); ctl.terminate(); } else ctl.enqueue(ch); } });
  return new Response(r.body?.pipeThrough(cut) ?? null, { status: r.status, headers: { ...pass, "content-type": r.headers.get("content-type") ?? "application/octet-stream" } });
}

async function hookRoute(c: Context, id: string) {
  const req = c.req.raw, h = loadHook(id), now = Date.now(), q = (h?.q ?? []).filter((x) => now - x.at < HOOK_TTL);
  if (req.method === "PUT") {
    const lock = (JSON.parse((await bodyOf(req, 1024)) ?? "{}") as { lock?: unknown }).lock;
    if (typeof lock !== "string" || !HEX64.test(lock)) return reply(c, 400, { error: "lock" });
    if (h && h.lock !== lock) return reply(c, 409, { error: "taken" });
    mkdirSync(`${dir}/hooks`, { recursive: true });
    writeFileSync(hookFile(id), JSON.stringify({ lock, q }));
    return reply(c, 200, { ok: true });
  }
  if (!h) return reply(c, 404, { error: "no such hook" });
  if (req.method === "POST") {
    const body = await bodyOf(req, HOOK_CAP);
    if (body === null) return reply(c, 413, { error: "too big" });
    if (q.length >= HOOK_Q) return reply(c, 429, { error: "queue full" });
    writeFileSync(hookFile(id), JSON.stringify({ lock: h.lock, q: [...q, { at: now, box: sealTo(id, body) }] }));
    return reply(c, 202, { ok: true });
  }
  if (req.method !== "GET") return reply(c, 405, { error: "method" });
  if (lockOf(String(req.headers.get("x-hook-key") ?? "")) !== h.lock) return reply(c, 403, { error: "key" });
  writeFileSync(hookFile(id), JSON.stringify({ lock: h.lock, q: [] }));
  return reply(c, 200, { items: q.map((x) => x.box) });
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
    writeFileSync(pubFile(id), JSON.stringify({ lock: e.lock, pub }));
    return reply(c, 200, { ok: true });
  }
  if (req.method === "DELETE") {
    const had = loadPub(id);
    if (!had) return reply(c, 404, { error: "no such page" });
    if (lockOf(String(req.headers.get("x-pub-key") ?? "")) !== had.lock) return reply(c, 403, { error: "key" });
    rmSync(pubFile(id), { force: true });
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
app.use("*", cors({ origin: "*", allowMethods: ["GET", "PUT", "POST", "OPTIONS"], allowHeaders: ["content-type", "x-hook-key"], exposeHeaders: ["x-relay-error", "mcp-session-id", "www-authenticate"] }));
// Per-IP rate limit on every route but /health (a probe must not be throttled). Memory store: one relay process. After CORS, so a 429 still carries it.
app.use("*", rateLimiter({
  windowMs: 60_000, limit: Number(process.env.RELAY_RATE ?? 600), standardHeaders: "draft-7",
  keyGenerator: (c) => getConnInfo(c).remote.address ?? "unknown", statusCode: 429, message: { error: "rate limit" },
  skip: (c) => c.req.path === "/health",
}));

app.get("/health", (c) => c.json({ ok: true }));
app.all("/fwd", forward);
app.all("/hook/:id{[0-9a-f]{64}}", (c) => hookRoute(c, c.req.param("id")));
app.all("/p/:file", (c) => {
  const p = /^([0-9a-f]{32})(?:\.(rss|ics|json))?$/.exec(c.req.param("file"));
  if (!p) return reply(c, 404, { error: "not found" });
  return publishRoute(c, p[1], p[2] ?? "").catch(() => c.body(null, 400));
});
app.all("/s/:id{[0-9a-f]{32}}", async (c) => {
  const id = c.req.param("id");
  if (c.req.method === "GET") return reply(c, 200, load(id));
  if (c.req.method !== "PUT") return reply(c, 405, { error: "method" });
  const body = await bodyOf(c.req.raw, MAX);
  if (body === null) return reply(c, 413, { error: "too big" });
  try {
    const { rev, blob } = JSON.parse(body);
    if (typeof blob !== "string" || !/^[0-9a-f]+$/.test(blob)) return reply(c, 400, { error: "blob" });
    const cur = load(id);
    if (rev !== cur.rev) return reply(c, 409, cur); // someone synced first: merge and retry
    writeFileSync(file(id), JSON.stringify({ rev: cur.rev + 1, blob }));
    return reply(c, 200, { rev: cur.rev + 1 });
  } catch {
    return reply(c, 400, { error: "json" });
  }
});
app.notFound((c) => reply(c, 404, { error: "not found" }));

export const relay = createAdaptorServer({ fetch: app.fetch });
if (process.argv[1]?.endsWith("relay.mts")) relay.listen(port, () => console.log(`relay on :${port}, storing ciphertext in ${dir}/`));
