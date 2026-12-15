// The one way out (ADR 0047): every request the shell, runtime, runner and native code makes goes through `netFetch`.
// Policy runs first (build limits, admin lists); each call, allowed or not, appends an egress.entry: a host, never a path, query or body.
// The log is local, capped and never synced. ESLint forbids a bare `fetch` anywhere else.
import { allowedFor, type Gate } from "../runtime/policy";

export type EgressEntry = { at: number; app: string; caller: { kind: "app" | "flow" | "ai" | "mcp" | "link" | "guest" | "job"; id: string }; host: string; method: string; out: number; in: number; status?: number; allowed: boolean; via?: string; why?: string };
type Opts = { kind?: EgressEntry["caller"]["kind"]; gate?: Gate; via?: string; real?: typeof fetch };

const KEY = "utopia:egress", MAX = 2000;
const ls = () => globalThis.localStorage as Storage | undefined;
let mem: EgressEntry[] | undefined;

/** The log, oldest first. */
export const egressLog = (): EgressEntry[] => {
  if (mem) return mem;
  try { mem = JSON.parse(ls()?.getItem(KEY) ?? "[]"); } catch { mem = []; }
  return mem!;
};
let timer: ReturnType<typeof setTimeout> | undefined;
const save = () => { timer ??= setTimeout(() => { timer = undefined; try { ls()?.setItem(KEY, JSON.stringify(egressLog())); } catch { /* a full store keeps the log in memory only */ } }, 1000); };
/** Append one entry; the oldest fall off past the cap. */
const logEgress = (e: EgressEntry) => { const l = egressLog(); l.push(e); if (l.length > MAX) l.splice(0, l.length - MAX); save(); };
export const clearEgress = () => { mem = []; try { ls()?.removeItem(KEY); } catch { /* nothing kept */ } };

/** Hosts by local day, newest day first: [{ day, hosts: [{ host, n, blocked }] }]. */
export function egressByDay(l: EgressEntry[] = egressLog()) {
  const days = new Map<string, Map<string, { n: number; blocked: number }>>();
  for (const e of [...l].reverse()) {
    const d = days.get(new Date(e.at).toLocaleDateString("en-CA")) ?? new Map(), h = d.get(e.host) ?? { n: 0, blocked: 0 };
    h.n++; if (!e.allowed) h.blocked++;
    d.set(e.host, h); days.set(new Date(e.at).toLocaleDateString("en-CA"), d);
  }
  return [...days].map(([day, h]) => ({ day, hosts: [...h].map(([host, v]) => ({ host, ...v })).sort((a, b) => b.n - a.n) }));
}

const sizeOf = (b: unknown) => (typeof b === "string" ? b.length : b instanceof ArrayBuffer || ArrayBuffer.isView(b) ? b.byteLength : (b as Blob | undefined)?.size ?? 0);
const origin = () => (typeof location !== "undefined" ? location.origin : "");

// Slow and flaky networks (ADR 0063): a request that gets no answer in time ends instead of hanging, an idempotent one is tried again with growing, jittered waits, and the same GET
// asked twice at once is sent once. Policy and the egress log (below) are unchanged: they see one request.
export const net = { getMs: 30_000, sendMs: 120_000, retries: 2, wait: 300 }; // headers must arrive within getMs (sendMs for a POST that carries a body); tests set retries to 0
const idem = (m: string) => m === "GET" || m === "HEAD";
const gone = (e: unknown) => (e as Error)?.name === "AbortError" && !/took too long/.test(String((e as Error)?.message));
const shared = new Map<string, { p: Promise<Response>; n: number }>();
const copyable = (r: Response) => typeof r.clone === "function" && !!r.body && !r.bodyUsed && !(Number(r.headers?.get("content-length") ?? NaN) >= 2_000_000) && !/event-stream|octet-stream|video|audio|zip/.test(r.headers?.get("content-type") ?? ""); // a big or streaming body is not held twice
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const offline = () => globalThis.navigator?.onLine === false;

async function once(real: typeof fetch, input: Parameters<typeof fetch>[0], init: RequestInit | undefined, ms: number): Promise<Response> {
  if (!ms || init?.signal?.aborted) return real(input, init);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(new Error("The network took too long to answer")), ms), outer = init?.signal;
  const stop = () => ctl.abort(outer?.reason);
  outer?.addEventListener("abort", stop, { once: true });
  try { return await real(input, { ...init, signal: ctl.signal }); } finally { clearTimeout(timer); outer?.removeEventListener("abort", stop); }
}
/** One logical request: the timeout, and for GET and HEAD a few more tries on a network error or a 502/503/504 (not offline, not a cancel). */
async function sturdy(real: typeof fetch, input: Parameters<typeof fetch>[0], init: RequestInit | undefined, method: string): Promise<Response> {
  const ms = idem(method) ? net.getMs : init?.body ? net.sendMs : net.getMs, tries = idem(method) ? net.retries : 0;
  for (let i = 0; ; i++) {
    try {
      const r = await once(real, input, init, ms);
      if (i < tries && [502, 503, 504].includes(r.status)) { await r.body?.cancel?.().catch(() => undefined); throw new Error(`${r.status}`); }
      return r;
    } catch (e) {
      if (i >= tries || gone(e) || offline() || init?.signal?.aborted) throw e;
      await sleep(net.wait * 2 ** i * (0.5 + Math.random())); // jitter: a crowd of devices coming back together does not arrive together
    }
  }
}
/** Identical GETs in flight at once share one request. A body that can't be copied cheaply (a stream, a big download) is asked for again instead. */
async function dedupe(real: typeof fetch, url: string, input: Parameters<typeof fetch>[0], init: RequestInit | undefined, method: string): Promise<Response> {
  if (method !== "GET" || init?.body || init?.signal || typeof input !== "string") return sturdy(real, input, init, method);
  const key = `${url}\n${JSON.stringify(init?.headers ?? "")}`;
  const have = shared.get(key);
  if (have) { // someone is already asking: wait for their answer, and read a copy of it
    have.n++;
    const r = await have.p;
    return copyable(r) ? r.clone() : sturdy(real, input, init, method);
  }
  const mine = { p: sturdy(real, input, init, method), n: 0 };
  shared.set(key, mine);
  void mine.p.then(() => shared.delete(key), () => shared.delete(key)); // registered first: nobody joins after the answer is in
  const r = await mine.p;
  return mine.n > 0 && copyable(r) ? r.clone() : r; // the first asker keeps the original unless others will copy it
}

/** A `fetch` for `app` ("shell", "sync", an app id…). Requests to blob:, data:, file: and the page's own origin never leave the device: not gated, not logged. */
export function netFetch(app: string, o: Opts = {}): typeof fetch {
  return (async (...args: Parameters<typeof fetch>) => {
    const [input, init] = args;
    const real = o.real ?? globalThis.fetch, url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^(https?|wss?):/i.test(url) && /^[a-z][a-z0-9+.-]*:/i.test(url)) return real(...args);
    if (origin() && (url.startsWith("/") || url.startsWith(origin()))) return dedupe(real, url, input, init, (init?.method ?? "GET").toUpperCase());
    let host = "";
    try { host = new URL(url).hostname.toLowerCase(); } catch { /* a bad URL fails below, in fetch */ }
    const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
    const e: EgressEntry = { at: Date.now(), app, caller: { kind: o.kind ?? "app", id: app }, host, method, out: sizeOf(init?.body), in: 0, allowed: true, ...(o.via && { via: o.via }) };
    if (host && !allowedFor(o.gate ?? "hosts", url)) {
      logEgress({ ...e, allowed: false, why: "policy" });
      throw new Error(`This build or your administrator doesn't allow reaching ${host}`);
    }
    try {
      const r = await dedupe(real, url, input, init, method);
      logEgress({ ...e, status: r.status, in: Number(r.headers?.get("content-length")) || 0 });
      return r;
    } catch (err) {
      logEgress({ ...e, why: "failed" });
      throw err;
    }
  }) as typeof fetch;
}
