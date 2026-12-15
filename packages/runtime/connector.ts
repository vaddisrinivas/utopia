// A connector: an outside service as data (docs/design/connectors.md), and one call to it. Pure: no device, no storage,
// so scripts (scripts/connector.mts) and the package lint use it too. Accounts and consent: connectors.ts.
import ipaddr from "ipaddr.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { ROOT_SCOPE, evaluate } from "../../src/a2ui/expressions";
import { basicFunctions } from "../../src/a2ui/functions";
import { b64 } from "../blocks/base64";
import { netFetch } from "../net/fetch";
const fetch = netFetch("connector", { kind: "mcp" });

type Auth = { type: "none" | "bearer" | "header" | "basic" | "query" | "google" | "oauth"; name?: string; label?: string; help?: string; scopes?: string[]; oauth?: OAuth };
/** Sign-in with OAuth 2 and PKCE, no client secret (a public client). `clientId: "ask"`: you enter your own app's id in Settings. `separator`: how scopes join (" ", or "," for Linear). */
export type OAuth = { authorize: string; token: string; clientId: string; scopes?: string[]; separator?: string; params?: Record<string, string> };
/**
 * `type`: a body that is text goes as it is with this content type (`text/calendar` for CalDAV), not as JSON.
 * `watch`: what a Workflows rule `when: "connector"` watches for new items: the field that names each, and the argument that takes the last check's time.
 * `tool` (MCP transport only): the MCP tool this op calls (defaults to the op's `name`, then its key); an MCP op has no `path`, and `body` is the tool's arguments.
 * `about`, `input`, `ro`: an op made from a server's tool list (mcpOps): its description, input JSON Schema, and whether it only reads.
 */
export type Op = {
  name?: string; method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "PROPFIND"; /* PROPFIND: WebDAV */ path?: string; tool?: string; query?: Record<string, unknown>; body?: unknown; type?: string; pick?: string; watch?: { id: string; since?: string }; about?: string; input?: unknown; ro?: true;
  /** Files: a `body` that is only "{file}" and an argument of bytes goes up as the file itself (content type: `type`, else "application/octet-stream"); `form`: a multipart form, an argument of bytes a file part (its name and type: the `name` and `mime` arguments). */
  form?: Record<string, unknown>;
  /** `"bytes"`: the answer comes back as bytes (a download), not parsed. */
  as?: "bytes";
  /** More answers: `cursor` sends the answer's `next` field back as `param`; `link` follows the URL in `next` (else the Link header's rel="next"); `page` counts up `param`. Stops at `max` (5, at most 50) or when there is no next. The items of every page come back as one list. */
  page?: { type: "cursor" | "link" | "page"; param?: string; next?: string; max?: number };
  /** The answer (after `pick`; each item of a list) reshaped with an A2UI value: `{"id": {"@path": "uid"}, "title": {"@call": "formatString", "args": {"value": "${name}!"}}}`. */
  map?: unknown;
  /** A live stream, not a call: Server-Sent Events, or a WebSocket (browsers can't set its headers: the key goes in the query). Each message is `pick`ed and `map`ped like an answer; see streamConnector. */
  stream?: "sse" | "ws";
};
/**
 * `sign`: every request is signed with the account's key instead of sending it (`auth` then only asks for it: use "basic" for AWS, whose user is the access key id and token the secret key).
 * `hmac`: HMAC of the body (or the path and query, `over: "url"`) under the token, in `header`, as hex (or base64), after `prefix`. `sigv4`: AWS Signature V4 (S3 and the rest of AWS).
 * `retry`: a 429 or 5xx is tried again up to `max` (3) times, waiting what Retry-After says, else `base` (500) ms doubling.
 */
export type Sign = { type: "hmac"; header: string; alg?: "sha1" | "sha256" | "sha512"; over?: "body" | "url"; encoding?: "hex" | "base64"; prefix?: string } | { type: "sigv4"; region: string; service: string };
/** `transport`: how a call is made. `"http"` (default): REST, one op → one request under `base`. `"mcp"`: `base` is an MCP server's Streamable-HTTP endpoint and each op → one `tools/call`. */
export type Connector = { id: string; name: string; icon?: string; base: string; transport?: "http" | "mcp"; auth: Auth; sign?: Sign; retry?: { max?: number; base?: number }; headers?: Record<string, string>; browser?: boolean; ops: Record<string, Op> };
/**
 * What you entered when connecting: the token or key (and a user name for basic, a base URL when it is "ask"). Google: `user` is the client id, the token lives in memory (drive.ts).
 * Signed in with OAuth (`oauth: true`): `user` is the client id, `refresh` the refresh token, `until` when the token expires (ms).
 */
export type Cred = { token?: string; user?: string; base?: string; oauth?: true; refresh?: string; until?: number };

const ID = /^[a-z0-9][a-z0-9-]*$/, METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "PROPFIND"], AUTH = ["none", "bearer", "header", "basic", "query", "google", "oauth"];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const local = (u: URL) => ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
/** A base URL a token may go to: https, or http on this machine (a local n8n). */
export const baseOk = (b: string) => {
  try {
    const u = new URL(b);
    return (u.protocol === "https:" || (u.protocol === "http:" && local(u))) && !u.username && !u.search && !u.hash;
  } catch {
    return false;
  }
};

/** Why a connector can't be used, or [] (the package lint and the built-in list's test both read this). */
export function connectorProblems(c: unknown, where = "connector"): string[] {
  if (!isObj(c)) return [`${where} must be an object`];
  const out: string[] = [], w = `${where} ${String(c.id ?? "")}`.trim();
  if (typeof c.id !== "string" || !ID.test(c.id)) out.push(`${where}: id must be lowercase letters, digits and -`);
  if (typeof c.name !== "string" || !c.name) out.push(`${w}: needs a name`);
  if (typeof c.base !== "string" || (c.base !== "ask" && !baseOk(c.base))) out.push(`${w}: base must be an https:// URL or "ask"`);
  const mcp = c.transport === "mcp";
  if (c.transport !== undefined && c.transport !== "http" && !mcp) out.push(`${w}: transport must be "http" or "mcp"`);
  const a = c.auth;
  if (!isObj(a) || !AUTH.includes(String(a.type))) out.push(`${w}: auth.type must be one of ${AUTH.join(", ")}`);
  else if ((a.type === "header" || a.type === "query") && (typeof a.name !== "string" || !a.name)) out.push(`${w}: auth ${a.type} needs a name`);
  else if (a.type === "google" && !(Array.isArray(a.scopes) && a.scopes.length && a.scopes.every((s) => typeof s === "string" && s.startsWith("https://www.googleapis.com/auth/")))) out.push(`${w}: auth google needs scopes`);
  if (isObj(a) && (a.type === "oauth" || a.oauth !== undefined)) {
    const o = a.oauth;
    if (!isObj(o) || typeof o.authorize !== "string" || !baseOk(o.authorize) || typeof o.token !== "string" || !baseOk(o.token)) out.push(`${w}: auth.oauth needs https authorize and token URLs`);
    else if (typeof o.clientId !== "string" || !o.clientId) out.push(`${w}: auth.oauth needs a clientId (or "ask")`);
    else if (o.scopes !== undefined && !(Array.isArray(o.scopes) && o.scopes.every((s) => typeof s === "string"))) out.push(`${w}: auth.oauth scopes must be text`);
  }
  if (c.headers !== undefined && !(isObj(c.headers) && Object.values(c.headers).every((v) => typeof v === "string"))) out.push(`${w}: headers must be text`);
  const sg = c.sign, hs = ["sha1", "sha256", "sha512"];
  if (sg !== undefined && !(isObj(sg) && ((sg.type === "hmac" && typeof sg.header === "string" && sg.header && (sg.alg === undefined || hs.includes(String(sg.alg)))) || (sg.type === "sigv4" && typeof sg.region === "string" && typeof sg.service === "string" && sg.region && sg.service)))) out.push(`${w}: sign must be hmac (with a header) or sigv4 (with region and service)`);
  if (c.retry !== undefined && !(isObj(c.retry) && [c.retry.max, c.retry.base].every((n) => n === undefined || (typeof n === "number" && n >= 0 && n <= 10_000)))) out.push(`${w}: retry takes max and base as numbers`);
  if (!isObj(c.ops) || !Object.keys(c.ops).length) out.push(`${w}: needs ops`);
  else for (const [k, o] of Object.entries(c.ops)) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(k)) out.push(`${w}: op name "${k}" must be letters and digits`);
    const badWatch = (o: Record<string, unknown>) => o.watch !== undefined && !(isObj(o.watch) && typeof o.watch.id === "string" && o.watch.id && (o.watch.since === undefined || typeof o.watch.since === "string"));
    if (!isObj(o)) out.push(`${w}.${k}: must be an object`);
    else if (mcp) {
      if (o.path !== undefined) out.push(`${w}.${k}: an MCP op has no path (it names a tool)`);
      else if (o.tool !== undefined && (typeof o.tool !== "string" || !o.tool)) out.push(`${w}.${k}: tool must name an MCP tool`);
      else if (badWatch(o)) out.push(`${w}.${k}: watch needs an id field`);
    } else if (typeof o.path !== "string" || !o.path.startsWith("/")) out.push(`${w}.${k}: path must start with /`);
    else if (o.method !== undefined && !METHODS.includes(String(o.method))) out.push(`${w}.${k}: method must be one of ${METHODS.join(", ")}`);
    else if (badWatch(o)) out.push(`${w}.${k}: watch needs an id field`);
    else if (o.type !== undefined && (typeof o.type !== "string" || !/^[\w.+-]+\/[\w.+-]+$/.test(o.type))) out.push(`${w}.${k}: type must be a content type like text/calendar`);
    else if (o.form !== undefined && !isObj(o.form)) out.push(`${w}.${k}: form must be an object`);
    else if (o.as !== undefined && o.as !== "bytes") out.push(`${w}.${k}: as must be "bytes"`);
    else if (o.stream !== undefined && o.stream !== "sse" && o.stream !== "ws") out.push(`${w}.${k}: stream must be "sse" or "ws"`);
    else if (o.page !== undefined && !(isObj(o.page) && ["cursor", "link", "page"].includes(String(o.page.type)) && (o.page.type !== "cursor" || (typeof o.page.next === "string" && typeof o.page.param === "string")) && (o.page.max === undefined || typeof o.page.max === "number"))) out.push(`${w}.${k}: page needs a type (cursor with next and param, link, or page)`);
  }
  return out;
}

// {arg} placeholders. A value that is only "{arg}" keeps the argument as it is (a number, a list, an object); a missing one drops its key.
const PH = /\{(\w+)\}/g, WHOLE = /^\{(\w+)\}$/;
const fill = (v: unknown, args: Record<string, unknown>): unknown => {
  if (typeof v === "string") {
    const m = WHOLE.exec(v);
    return m ? args[m[1]] : v.replace(PH, (_, k) => (args[k] == null ? "" : typeof args[k] === "object" ? JSON.stringify(args[k]) : String(args[k])));
  }
  if (Array.isArray(v)) return v.map((x) => fill(x, args)).filter((x) => x !== undefined);
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, args)]).filter(([, x]) => x !== undefined));
  return v;
};
const pick = (v: unknown, path?: string) => (path ? path.split(".").reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), v) : v);
const reason = (j: unknown): string => {
  if (!isObj(j)) return "";
  const e = j.error_description ?? j.error ?? j.message ?? j.errors;
  return typeof e === "string" ? e : isObj(e) && typeof e.message === "string" ? e.message : Array.isArray(e) && isObj(e[0]) && typeof e[0].message === "string" ? e[0].message : "";
};

/** True for any address that isn't ordinary public unicast: private, loopback, link-local (incl. cloud metadata), CGNAT, ULA, multicast, unspecified, reserved, and v6 forms that embed v4 (6to4, NAT64, Teredo). Unparseable counts as blocked. */
export function blockedAddress(ip: string): boolean {
  try {
    return ipaddr.process(ip.replace(/^\[|\]$/g, "")).range() !== "unicast";
  } catch {
    return true;
  }
}

const LOCAL = /^([^.]+|.*\.(local|localhost|internal|lan|home\.arpa))$/i;
/**
 * The relay's `/fwd` check (scripts/relay.mts): https only, under the connector's base, and either a built-in connector's origin or a
 * public host name (no IP, no localhost or .local: the relay is no way into its own network). "" when it may go, else why not.
 * A public name that resolves to a private address is refused at connect time instead (`blockedAddress`, in the relay).
 */
export function fwdRefusal(url: string, base: string, builtins: string[]): string {
  let u: URL, b: URL;
  try {
    u = new URL(url);
    b = new URL(`${base.replace(/\/+$/, "")}/`);
  } catch {
    return "not a web address";
  }
  if (u.protocol !== "https:" || b.protocol !== "https:" || u.username || u.password) return "https only";
  const raw = b.pathname.replace(/\/$/, ""); // the base's own path: an MCP call's url is exactly the base, a REST call's is under it
  if (u.origin !== b.origin || !(u.pathname === raw || u.pathname.startsWith(`${raw}/`))) return "that leaves the connector's base";
  if (!builtins.includes(u.origin) && (ipaddr.isValid(u.hostname.replace(/^\[|\]$/g, "")) || LOCAL.test(u.hostname))) return "not a public host";
  return "";
}

/** Sets the account's auth on the request: a bearer header for OAuth/bearer/google, a named header, Basic, or a query parameter (on `url`, REST only). A connector that signs keeps its key to itself: `sign`. */
function authorize(c: Connector, cred: Cred, headers: Record<string, string>, url?: URL) {
  const t = cred.token ?? "", a = c.auth;
  if (c.sign) return;
  if (cred.oauth || a.type === "bearer" || a.type === "google" || a.type === "oauth") headers.authorization = `Bearer ${t}`;
  else if (a.type === "header") headers[a.name!] = t;
  else if (a.type === "basic") headers.authorization = `Basic ${btoa(`${cred.user ?? ""}:${t}`)}`;
  else if (a.type === "query" && url) url.searchParams.set(a.name!, t);
}

type Body = string | Uint8Array | FormData;
const HMAC = { sha1, sha256, sha512 };
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
/**
 * Signs a request in place, from the account's key (`cred.token`; for AWS also `cred.user`, the access key id). SigV4 as AWS documents it:
 * host, content type and the x-amz-* headers are signed; S3 also gets x-amz-content-sha256 and its path as it is (the others encode it twice).
 */
export function sign(c: Connector, cred: Cred, method: string, url: URL, headers: Record<string, string>, body?: Body, now = new Date()) {
  const s = c.sign;
  if (!s) return;
  if (body !== undefined && typeof body !== "string" && !(body instanceof Uint8Array)) throw new Error(`${c.name} signs its requests: a form can't be sent to it, send the file itself`);
  const bytes = typeof body === "string" ? utf8ToBytes(body) : (body ?? new Uint8Array());
  if (s.type === "hmac") {
    const mac = hmac(HMAC[s.alg ?? "sha256"], utf8ToBytes(cred.token ?? ""), s.over === "url" ? utf8ToBytes(url.pathname + url.search) : bytes);
    headers[s.header] = (s.prefix ?? "") + (s.encoding === "base64" ? b64(mac) : bytesToHex(mac));
    return;
  }
  const amz = now.toISOString().replace(/[-:]|\.\d+/g, ""), day = amz.slice(0, 8), scope = `${day}/${s.region}/${s.service}/aws4_request`, s3 = s.service === "s3", payload = bytesToHex(sha256(bytes));
  headers["x-amz-date"] = amz;
  if (s3) headers["x-amz-content-sha256"] = payload;
  const sent: Record<string, string> = { host: url.host };
  for (const [k, v] of Object.entries(headers)) if (/^(x-amz-|content-type$)/i.test(k)) sent[k.toLowerCase()] = v.trim();
  const names = Object.keys(sent).sort(), path = s3 ? url.pathname : url.pathname.split("/").map((x) => enc(x)).join("/");
  const query = [...url.searchParams].map(([k, v]) => [enc(k), enc(v)]).sort(([a, b], [x, y]) => (a === x ? (b < y ? -1 : 1) : a < x ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&");
  const canon = [method, path, query, names.map((n) => `${n}:${sent[n]}\n`).join(""), names.join(";"), payload].join("\n");
  const hm = (k: Uint8Array | string, m: string) => hmac(sha256, typeof k === "string" ? utf8ToBytes(k) : k, utf8ToBytes(m));
  const sig = bytesToHex(hm(hm(hm(hm(hm(`AWS4${cred.token ?? ""}`, day), s.region), s.service), "aws4_request"), `AWS4-HMAC-SHA256\n${amz}\n${scope}\n${bytesToHex(sha256(utf8ToBytes(canon)))}`));
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${cred.user ?? ""}/${scope}, SignedHeaders=${names.join(";")}, Signature=${sig}`;
}

const RETRY = new Set([429, 500, 502, 503, 504]);
/** How long to wait before trying again: the service's Retry-After (seconds, or a date), else base doubling each time; never over 30 s. */
const delay = (r: Response, n: number, base: number) => {
  const h = r.headers.get("retry-after"), t = h ? (/^\d+(\.\d+)?$/.test(h) ? Number(h) * 1000 : Date.parse(h) - Date.now()) : NaN;
  return Math.min(30_000, Math.max(0, Number.isFinite(t) ? t : base * 2 ** n));
};
/**
 * The one network step for both transports: a direct request, or the same request in an envelope to your relay's `/fwd`
 * (which sends it on to `base`'s origin only). Fails after 15 s; the answer is read as text and refused past 1 MB (bytes: 25 MB).
 * A 429 or 5xx is tried again when the connector says `retry`.
 */
async function send(c: Connector, url: string, base: string, method: string, headers: Record<string, string>, sent: Body | undefined, f: typeof fetch, via?: string, bin = false): Promise<{ r: Response; text: string; bytes?: Uint8Array }> {
  if (via && (bin || (sent !== undefined && typeof sent !== "string"))) throw new Error("Files can't go through your relay: send them from here");
  const tries = c.retry ? (c.retry.max ?? 3) : 0;
  for (let n = 0; ; n++) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 15_000);
    let r: Response;
    try {
      r = await f(via ? `${via.replace(/\/+$/, "")}/fwd` : url, via ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url, base, method, headers, body: sent }), signal: stop.signal } : { method, headers, body: sent as BodyInit, signal: stop.signal });
    } catch (e) {
      throw new Error(stop.signal.aborted ? `${c.name} didn't answer` : via ? `Couldn't reach your relay: ${(e as Error).message}` : c.browser === false && typeof document !== "undefined" ? `${c.name} doesn't answer browsers: use Utopia on your phone, or send it through your relay (Settings → Connections)` : `Couldn't reach ${c.name}: ${(e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
    if (via && r.headers.get("x-relay-error")) throw new Error(`Your relay refused it: ${r.headers.get("x-relay-error")}`);
    if (n < tries && RETRY.has(r.status)) {
      await new Promise((ok) => setTimeout(ok, delay(r, n, c.retry?.base ?? 500)));
      continue;
    }
    if (bin) {
      const bytes = new Uint8Array(await r.arrayBuffer().catch((): never => { throw new Error(`${c.name}'s answer broke off`); }));
      if (bytes.length > 25 * 2 ** 20) throw new Error(`${c.name}'s answer is too big`);
      return { r, text: r.ok ? "" : new TextDecoder().decode(bytes.slice(0, 2000)), bytes };
    }
    const text = await r.text().catch(() => Promise.reject(new Error(via ? "Your relay cut the answer off: too big or too slow" : `${c.name}'s answer broke off`)));
    if (text.length > 1_000_000) throw new Error(`${c.name}'s answer is too big`);
    return { r, text };
  }
}

/** An answer reshaped: `pick`ed, then `map`ped (each item of a list) with an A2UI value read against the answer. */
const shape = (v: unknown, o: Op) => {
  const x = pick(v, o.pick);
  if (o.map === undefined) return x;
  const one = (d: unknown) => evaluate(o.map, { data: d, scope: ROOT_SCOPE, functions: basicFunctions });
  try {
    return Array.isArray(x) ? x.map(one) : one(x);
  } catch (e) {
    throw new Error(`Couldn't map the answer: ${(e as Error).message}`);
  }
};
const parse = (text: string): unknown => {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text; // plain text stays text
  }
};

/** A call made ready: where it goes, its headers and body (not yet signed: `sign` sees each page's own). */
type Ready = { o: Op; base: string; url: URL; method: string; headers: Record<string, string>; body?: Body; inBase: (u: URL) => boolean };
function prepare(c: Connector, op: string, args: Record<string, unknown>, cred: Cred): Ready {
  const o = Object.hasOwn(c.ops, op) ? c.ops[op] : undefined;
  if (!o || typeof o.path !== "string") throw new Error(`${c.name} has no ${op}`);
  const base = (c.base === "ask" ? cred.base ?? "" : c.base).replace(/\/+$/, "");
  if (!baseOk(base)) throw new Error(`${c.name} needs a web address: connect it in Settings → Connections`);
  if (c.auth.type !== "none" && !cred.token) throw new Error(`Connect ${c.name} in Settings → Connections`);
  const path = o.path.replace(PH, (_, k) => {
    if (args[k] == null || args[k] === "") throw new Error(`${c.name} ${o.name ?? op} needs ${k}`);
    return encodeURIComponent(String(args[k]));
  });
  const root = new URL(`${base}/`), url = new URL(base + path), inBase = (u: URL) => u.origin === root.origin && u.pathname.startsWith(root.pathname);
  if (!inBase(url) || /\/\.\.?(\/|$)/.test(path)) throw new Error(`${c.name}: that path leaves ${root.host}`);
  for (const [k, v] of Object.entries((fill(o.query ?? {}, args) ?? {}) as Record<string, unknown>)) if (v !== "" && v != null) url.searchParams.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  const headers: Record<string, string> = { accept: "application/json", ...c.headers };
  authorize(c, cred, headers, url);
  const method = o.method ?? (o.body === undefined && o.form === undefined ? "GET" : "POST"), plain = method === "GET" || o.body === undefined ? undefined : fill(o.body, args);
  let body: Body | undefined;
  if (o.form !== undefined && method !== "GET") { // multipart: the browser (or phone) adds the boundary
    body = new FormData();
    for (const [k, v] of Object.entries((fill(o.form, args) ?? {}) as Record<string, unknown>)) {
      if (v instanceof Uint8Array) body.append(k, new Blob([v as Uint8Array<ArrayBuffer>], { type: String(args.mime ?? "application/octet-stream") }), String(args.name ?? k));
      else if (v != null) body.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
  } else if (plain instanceof Uint8Array) { // a file as the body
    body = plain;
    headers["content-type"] = o.type ?? String(args.mime ?? "application/octet-stream");
  } else if (plain !== undefined) {
    const raw = typeof o.type === "string" && typeof plain === "string"; // text as it is (an .ics to CalDAV), else JSON
    headers["content-type"] = raw ? o.type! : "application/json";
    body = raw ? (plain as string) : JSON.stringify(plain);
  }
  return { o, base, url, method, headers, body, inBase };
}

/** The next page's address from a Link header (`<…>; rel="next"`). */
const linkNext = (r: Response) => /<([^>]+)>\s*;\s*rel="?next"?/i.exec(r.headers.get("link") ?? "")?.[1];

/**
 * One call. The URL is the base plus the op's path with each {arg} URL-encoded; it must stay under the base (so no app
 * can send the token to another host). Fails after 15 s, past 1 MB, or with the service's own reason on an error.
 * With `page` the next pages follow (the answer is one list); with `as: "bytes"` the answer is the file's bytes.
 */
export async function callConnector(c: Connector, op: string, args: Record<string, unknown>, cred: Cred, f: typeof fetch = (...a) => fetch(...a), via?: string): Promise<unknown> {
  if (c.transport === "mcp") return callMcp(c, op, args, cred, f, via);
  const { o, base, url: first, method, headers, body, inBase } = prepare(c, op, args, cred);
  if (o.stream) throw new Error(`${c.name} ${o.name ?? op} is a live stream: open it as one`);
  const max = Math.min(o.page?.max ?? 5, 50), out: unknown[] = [];
  let url = first;
  for (let n = 1; ; n++) {
    const h = { ...headers };
    sign(c, cred, method, url, h, body);
    const { r, text, bytes } = await send(c, url.href, base, method, h, body, f, via, o.as === "bytes");
    const v = parse(text);
    if (!r.ok) throw Object.assign(new Error(`${c.name} said ${r.status}${((m) => (m ? `: ${m}` : ""))(reason(v))}`), { status: r.status });
    if (bytes) return bytes;
    const items = shape(v, o), p = o.page;
    if (!p) return items;
    out.push(...(Array.isArray(items) ? items : [items]));
    const nx = p.type === "page" ? (Array.isArray(items) && items.length ? n + 1 : undefined) : p.type === "cursor" ? pick(v, p.next) : ((p.next ? pick(v, p.next) : undefined) ?? linkNext(r));
    if (n >= max || nx == null || nx === "" || nx === false) return out;
    url = new URL(first);
    if (p.type === "link") {
      url = new URL(String(nx), first);
      if (!inBase(url)) return out; // never follow a link off the connector's base
    } else url.searchParams.set(p.param ?? "page", String(nx));
  }
}

/**
 * A live op (`stream: "sse"` or `"ws"`): each message, parsed, picked and mapped like an answer, goes to `on` until the stream ends
 * or `signal` aborts. Resolves then; rejects when it can't open. Not through the relay.
 */
export async function streamConnector(c: Connector, op: string, args: Record<string, unknown>, cred: Cred, on: (m: unknown) => void, signal?: AbortSignal, f: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  const { o, method, headers, body, url } = prepare(c, op, args, cred);
  if (!o.stream) throw new Error(`${c.name} ${o.name ?? op} isn't a live stream`);
  const emit = (t: string) => on(shape(parse(t), o));
  if (o.stream === "ws") {
    const ws = new WebSocket(url.href.replace(/^http/, "ws"));
    await new Promise<void>((ok, no) => {
      let open = false;
      signal?.addEventListener("abort", () => ws.close());
      ws.onopen = () => (open = true);
      ws.onmessage = (e) => emit(String(e.data));
      ws.onerror = () => !open && no(new Error(`Couldn't reach ${c.name}`));
      ws.onclose = () => ok();
    });
    return;
  }
  headers.accept = "text/event-stream";
  sign(c, cred, method, url, headers, body);
  const r = await f(url.href, { method, headers, body: body as BodyInit, signal }).catch((e) => Promise.reject(new Error(`Couldn't reach ${c.name}: ${(e as Error).message}`)));
  if (!r.ok || !r.body) throw Object.assign(new Error(`${c.name} said ${r.status}${((m) => (m ? `: ${m}` : ""))(reason(parse(await r.text().catch(() => ""))))}`), { status: r.status });
  const rd = r.body.getReader(), dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const evs = buf.split(/\r?\n\r?\n/);
      buf = evs.pop() ?? "";
      for (const e of evs) {
        const d = e.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
        if (d) emit(d);
      }
    }
  } catch (e) {
    if (!signal?.aborted) throw e;
  }
}

// --- MCP transport (docs/design/mcp.md): an MCP server as a connector, on the official SDK's client. The SDK does the protocol
// (initialize, session id, protocol version, JSON-RPC); its transport is handed our fetch below, so every message still goes through
// `send` (caps, SSRF base check, the relay `/fwd` on phones) and carries the account's token. Each message is one request/answer. ---
/** An MCP message out of an SSE or JSON answer: the last `data:` line that parses as an object, else the plain JSON. */
const mcpParse = (text: string): unknown => {
  const t = text.trim();
  if (!t) return undefined;
  if (/^(event|data|id|retry):/m.test(t) && t.includes("data:")) {
    const datas = t.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
    for (let i = datas.length - 1; i >= 0; i--) try { const j = JSON.parse(datas[i]); if (isObj(j)) return j; } catch {}
    return undefined;
  }
  try { return JSON.parse(t); } catch { return undefined; }
};
/** The text of a tool result's `content` items, joined (for an error, or when there's nothing structured). */
const mcpText = (result: Record<string, unknown>): string =>
  (Array.isArray(result.content) ? result.content : []).filter((x): x is { text: string } => isObj(x) && x.type === "text" && typeof x.text === "string").map((x) => x.text).join("\n").trim();
/** A tool result as data: its `structuredContent` if any, else its text content (parsed as JSON when it is), else the content array. */
const mcpValue = (result: unknown): unknown => {
  if (!isObj(result)) return result;
  if (result.structuredContent !== undefined) return result.structuredContent;
  const text = mcpText(result);
  if (text) { try { return JSON.parse(text); } catch { return text; } }
  return result.content ?? result;
};
type Conn = { client: import("@modelcontextprotocol/sdk/client/index.js").Client; sid?: string; st: { f: typeof fetch; via?: string; stateless?: boolean; down?: boolean } };
// Open sessions, in memory only: endpoint + token → the connected SDK client (it keeps Mcp-Session-Id and MCP-Protocol-Version).
const sessions = new Map<string, Promise<Conn>>();
/** Forget every MCP session (tests; a server forgetting one is handled on its own). */
export const mcpForget = () => sessions.clear();
/** The SDK's `fetch`: each POST goes through `send` with the account's auth; the answer (JSON or SSE-framed) becomes one JSON reply. */
const mcpWire = (c: Connector, cred: Cred, st: Conn["st"]): typeof fetch => async (url, init) => {
  if (init?.method !== "POST") return new Response(null, { status: 405 }); // no standalone stream, no DELETE: a message is one request
  const headers: Record<string, string> = { ...Object.fromEntries(new Headers(init.headers)), ...c.headers };
  if (st.stateless) delete headers["mcp-session-id"];
  authorize(c, cred, headers);
  const body = String(init.body), call = "id" in JSON.parse(body);
  let got: Awaited<ReturnType<typeof send>>;
  try { got = await send(c, String(url), String(url), "POST", headers, body, st.f, st.via); } catch (e) { if (!call) return new Response(null, { status: 202 }); st.down = true; throw e; } // a refused notification (initialized) is no matter
  const { r, text } = got, msg = mcpParse(text);
  if (call && !r.ok || (call && !isObj(msg))) throw Object.assign(new Error(`${c.name} said ${isObj(msg) && isObj(msg.error) ? (typeof msg.error.message === "string" ? msg.error.message : "an MCP error") : r.status}`), { status: r.status, www: r.headers.get("www-authenticate") ?? undefined });
  const sid = r.headers.get("mcp-session-id");
  return call ? new Response(JSON.stringify(msg), { headers: { "content-type": "application/json", ...(sid && { "mcp-session-id": sid }) } }) : new Response(null, { status: 202 });
};
/** Connect the SDK client (initialize). A server that refuses it is called statelessly, as before; a 401 or an unreachable server is the error. */
async function mcpConnect(c: Connector, endpoint: string, cred: Cred, f: typeof fetch, via?: string): Promise<Conn> {
  globalThis.TransformStream ??= (await import("web-streams-polyfill")).TransformStream as unknown as typeof TransformStream; // Hermes has no web streams; the SDK's SSE parser extends one
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js"), { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const make = async (stateless: boolean): Promise<Conn> => {
    const st: Conn["st"] = { f, via, stateless }, client = new Client({ name: "Utopia", version: "1" }, { capabilities: {} });
    const t = new StreamableHTTPClientTransport(new URL(endpoint), { fetch: mcpWire(c, cred, st), ...(stateless && { sessionId: "stateless" }) }); // a preset id: the SDK skips initialize
    try { await client.connect(t); } catch (e) { if (stateless || st.down || (e as { status?: number }).status === 401) throw e; return make(true); }
    return { client, sid: stateless ? undefined : t.sessionId, st };
  };
  return make(false);
}
/** One request to the MCP endpoint, the result unwrapped (a JSON-RPC error, or a non-200 with no message, throws the server's own reason; a 401 carries `www`, its WWW-Authenticate). */
async function mcpRpc(c: Connector, endpoint: string, method: string, params: unknown, cred: Cred, f: typeof fetch, via?: string): Promise<unknown> {
  const { ResultSchema, McpError } = await import("@modelcontextprotocol/sdk/types.js");
  const key = `${endpoint} ${cred.token ?? ""}`;
  const open = () => {
    let p = sessions.get(key);
    if (!p) sessions.set(key, (p = mcpConnect(c, endpoint, cred, f, via).catch((e) => (sessions.delete(key), Promise.reject(e)))));
    return p;
  };
  const go = async (conn: Conn) => {
    conn.st.f = f;
    conn.st.via = via;
    try { return await conn.client.request({ method, params } as never, ResultSchema); } catch (e) {
      throw e instanceof McpError ? new Error(`${c.name} said ${e.message.replace(/^MCP error -?\d+: /, "")}`) : e;
    }
  };
  const conn = await open();
  try { return await go(conn); } catch (e) {
    if ((e as { status?: number }).status !== 404 || !conn.sid) throw e;
    sessions.delete(key); // the session expired: start a new one, once
    return go(await open());
  }
}
/** The endpoint: a query string is kept (some hosted servers put the user in it), but only the rest has to be a base a token may go to. */
const mcpBase = (c: Connector, cred: Cred) => {
  const b = c.base === "ask" ? cred.base ?? "" : c.base, q = b.indexOf("?"), at = (q < 0 ? b : b.slice(0, q)).replace(/\/+$/, "");
  if (!baseOk(at)) throw new Error(`${c.name} needs a web address: connect it in Settings → Connections`);
  if (c.auth.type !== "none" && !cred.token) throw new Error(`Connect ${c.name} in Settings → Connections`);
  return q < 0 ? at : at + b.slice(q);
};
/** An op on an MCP connector → one `tools/call`. The op's `tool` (or its `name`/key) is the tool; its `body` filled from `args` (or `args` itself) the arguments. */
export async function callMcp(c: Connector, op: string, args: Record<string, unknown>, cred: Cred, f: typeof fetch = (...a) => fetch(...a), via?: string): Promise<unknown> {
  const o = Object.hasOwn(c.ops, op) ? c.ops[op] : undefined;
  if (!o) throw new Error(`${c.name} has no ${op}`);
  const base = mcpBase(c, cred), name = o.tool ?? o.name ?? op, toolArgs = o.body !== undefined ? fill(o.body, args) : args;
  const result = await mcpRpc(c, base, "tools/call", { name, arguments: toolArgs ?? {} }, cred, f, via);
  if (isObj(result) && result.isError) throw new Error(`${c.name}: ${mcpText(result) || "that tool failed"}`);
  return o.pick ? pick(result, o.pick) : mcpValue(result);
}
export type McpTool = { name: string; title?: string; description?: string; inputSchema?: unknown; annotations?: { readOnlyHint?: boolean } };
/** The MCP server's own tool list (`tools/list`), each `{ name, description?, inputSchema? }` — for an app or the picker to show what it offers. */
export async function mcpTools(c: Connector, cred: Cred, f: typeof fetch = (...a) => fetch(...a), via?: string): Promise<McpTool[]> {
  const result = await mcpRpc(c, mcpBase(c, cred), "tools/list", {}, cred, f, via);
  return isObj(result) && Array.isArray(result.tools) ? (result.tools as McpTool[]) : [];
}
/** A server's tools as ops, one each, so apps, Workflows and the assistant use them with no hand-written op. The key is the tool's name made op-safe. */
export const mcpOps = (tools: McpTool[]): Record<string, Op> =>
  Object.fromEntries(tools.filter((t) => isObj(t) && typeof t.name === "string" && t.name).map((t) => [
    t.name.replace(/\W/g, "_").replace(/^[^A-Za-z]/, "t$&"),
    { tool: t.name, name: t.title ?? t.name, ...(t.description && { about: String(t.description).slice(0, 500) }), ...(isObj(t.inputSchema) && { input: t.inputSchema }), ...(t.annotations?.readOnlyHint && { ro: true as const }) },
  ]));

/**
 * MCP authorization (spec 2025-06-18): after a 401, where to sign in. The resource metadata named in WWW-Authenticate (else the
 * server's well-known one) gives the authorization server; its metadata the endpoints; dynamic client registration a public client
 * for `redirect`. The OAuth to put in the connector's `auth.oauth`; signIn then runs the usual PKCE sign-in.
 */
export async function mcpOAuth(base: string, www: string | undefined, redirect: string, f: typeof fetch = (...a) => fetch(...a)): Promise<OAuth> {
  const json = async (u: string, init?: RequestInit) => {
    const r = await f(u, { ...init, headers: { accept: "application/json", ...init?.headers } });
    const j = await r.json().catch(() => null);
    if (!r.ok || !isObj(j)) throw new Error(`${new URL(u).host} has no sign-in for this server`);
    return j;
  };
  const at = new URL(base), meta = /resource_metadata="([^"]+)"/.exec(www ?? "")?.[1] ?? `${at.origin}/.well-known/oauth-protected-resource`;
  const pr = await json(meta).catch(() => ({}) as Record<string, unknown>), issuer = String((Array.isArray(pr.authorization_servers) && pr.authorization_servers[0]) || at.origin).replace(/\/+$/, "");
  const iu = new URL(issuer), path = iu.pathname === "/" ? "" : iu.pathname;
  const as = await json(`${iu.origin}/.well-known/oauth-authorization-server${path}`).catch(() => json(`${iu.origin}/.well-known/openid-configuration${path}`));
  if (typeof as.authorization_endpoint !== "string" || typeof as.token_endpoint !== "string" || typeof as.registration_endpoint !== "string") throw new Error(`${iu.host} doesn't let apps register: paste a token instead`);
  const reg = await json(as.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Utopia", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }) });
  if (typeof reg.client_id !== "string") throw new Error(`${iu.host} didn't register Utopia`);
  const scopes = Array.isArray(pr.scopes_supported) ? pr.scopes_supported.filter((s): s is string => typeof s === "string") : [];
  return { authorize: as.authorization_endpoint, token: as.token_endpoint, clientId: reg.client_id, ...(scopes.length && { scopes }), params: { resource: base.split("?")[0] } };
}

// OAuth 2 refresh (sign-in itself: oauth.ts, expo-auth-session). No client secret anywhere, so only services that take a public client work.
const tokens = async (c: Connector, clientId: string, form: Record<string, string>, f: typeof fetch, old?: Cred): Promise<Cred> => {
  let r: Response, j: Record<string, unknown>;
  try {
    r = await f(c.auth.oauth!.token, { method: "POST", headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...form, client_id: clientId }).toString() });
    j = await r.json().catch(() => ({}));
  } catch (e) {
    throw new Error(`Couldn't reach ${c.name}: ${(e as Error).message}`);
  }
  if (!r.ok || typeof j.access_token !== "string") throw Object.assign(new Error(`${c.name} sign-in failed${((m) => (m ? `: ${m}` : ""))(reason(j))}`), { status: r.status || 400 });
  const life = Number(j.expires_in), refresh = typeof j.refresh_token === "string" ? j.refresh_token : old?.refresh; // a service that doesn't rotate keeps the old one
  return { oauth: true, user: clientId, token: j.access_token, ...(refresh && { refresh }), ...(life > 0 && { until: Date.now() + life * 1000 }) };
};
// One refresh per refresh token at a time: services that rotate them refuse a second use.
const renewing = new Map<string, Promise<Cred>>();
const again = (c: Connector) => new Error(`Reconnect ${c.name} in Settings → Connections`);
const renew = (c: Connector, cred: Cred, f: typeof fetch) => {
  const k = cred.refresh;
  if (!k) return Promise.reject(again(c));
  const p = renewing.get(k) ?? tokens(c, cred.user ?? "", { grant_type: "refresh_token", refresh_token: k }, f, cred).catch((e) => Promise.reject(e.status ? again(c) : e)).finally(() => renewing.delete(k));
  renewing.set(k, p);
  return p;
};
/**
 * A call on a signed-in account: refreshes the token first when it has expired (or is about to), and once more if the
 * service says 401; `save` keeps each new one. A 401 after that, or no refresh token: "Reconnect X in Settings → Connections".
 */
export async function callSignedIn(c: Connector, op: string, args: Record<string, unknown>, cred: Cred, save: (c: Cred) => void, f: typeof fetch = (...a) => fetch(...a), via?: string) {
  let fresh = false;
  const next = async () => (save((cred = await renew(c, cred, f))), (fresh = true));
  const call = () => callConnector(c, op, args, cred, f, via);
  if (cred.until && cred.until - 60_000 < Date.now()) await next();
  try {
    return await call();
  } catch (e) {
    if ((e as { status?: number }).status !== 401) throw e;
    if (fresh) throw again(c);
    await next();
    return call().catch((e2) => Promise.reject((e2 as { status?: number }).status === 401 ? again(c) : e2));
  }
}

/** A Workflows target that calls a connector: `connector:<account>/<op>` → [account key, op]. */
export const parseTarget = (t: string) => /^connector:([a-z0-9][a-z0-9.-]*)\/([A-Za-z]\w*)$/.exec(t)?.slice(1) as [string, string] | undefined;
