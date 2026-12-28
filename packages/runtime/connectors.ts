// Connectors: outside services as data (docs/design/connectors.md). An app or a Workflow names an op ("notion.search");
// the host fills it, signs it with the account you connected, and sends it to that service only. Apps never see a token.
import { tryParse } from "@utopia/util/json";
import { trimSlash } from "@utopia/util/url";
import { has } from "@utopia/net/build";
import { boundTo, callConnector, callSignedIn, connectorProblems, type Connector, type Cred } from "./connector";
import { googleAccess } from "./session/drive";
import { secret, setSecret } from "@utopia/net/secrets";
import { hostAllowed, relayAllowed } from "@utopia/net/egress";
import { UserError, w } from "@utopia/util/say";
import type { Role } from "./session/session";
import { BUILT_INS } from "./builtins";
import { netFetch } from "@utopia/net/fetch";
import { ls } from "@utopia/util/store";
const fetch = netFetch("connector");

const hostOf = (u: string) => { try { return new URL(u).host; } catch { return u; } };

export * from "./connector";
/** A connector as an app can use it: `key` names its account (a built-in one's id, or "<app>.<id>" for an app's own). */
export type Use = { key: string; def: Connector; own: boolean };

// Accounts: one secret ("conn"), a map from account key to what you entered. Which apps may use each: per device, not secret.
const APPS = "utopia:connApps";
const all = (): Record<string, Cred> => {
  try {
    return JSON.parse(secret("conn") || "{}");
  } catch {
    return {};
  }
};
export const cred = (key: string): Cred | undefined => all()[key];
export const setCred = (key: string, c: Cred | null) => {
  const next = { ...all() };
  if (c) next[key] = c;
  else delete next[key];
  setSecret("conn", Object.keys(next).length ? JSON.stringify(next) : "");
  if (!c) allowApp(key, null);
};
const grants = (): Record<string, string[]> => {
  try {
    return JSON.parse(ls().getItem(APPS) ?? "{}");
  } catch {
    return {};
  }
};
/** Apps (and "workflows") allowed to use an account. */
export const appsFor = (key: string) => grants()[key] ?? [];
/** Allow or stop one app; app null forgets the account's list. */
export function allowApp(key: string, app: string | null, on = true) {
  const g = grants(), now = (g[key] ?? []).filter((a) => a !== app);
  if (app && on) now.push(app);
  if (app && now.length) g[key] = now;
  else delete g[key];
  if (Object.keys(g).length) ls().setItem(APPS, JSON.stringify(g));
  else ls().removeItem(APPS);
}

/** What the person let an app do outside itself (use their accounts, run from links, run while closed): not for another file that takes its id. */
export function forgetAllowed(app: string) {
  Object.keys(grants()).forEach((k) => allowApp(k, app, false));
  ls().removeItem(`utopia:runLinks:${app}`);
  const yes = ls().getItem("utopia:runAsked"); // the actions a link may run without asking again (runlink.ts)
  if (yes) ls().setItem("utopia:runAsked", JSON.stringify(tryParse<string[]>(yes, []).filter((a) => !a.startsWith(`${app}/`))));
  const { [app]: runs, ...others } = tryParse<Record<string, unknown>>(ls().getItem("utopia:asked-schedules") ?? "{}", {}); // the background runs it asked for (runner/schedule.ts)
  if (runs) ls().setItem("utopia:asked-schedules", JSON.stringify(others));
}

// A small, bounded, value-free call log (Settings → Privacy, N15): per call {app, account, op, time, ok}, newest first, capped.
// Never the arguments, the answer or a token — only that an app reached an account for an op, and whether it worked.
const LOG = "utopia:connlog", LOGMAX = 1000;
/** `host` and `bytes` (the answer's content-length, when the service sent one) are what the egress log (H082) adds; both are optional so older entries still read. */
export type ConnCall = { app: string; account: string; op: string; at: number; ok: boolean; host?: string; bytes?: number };
/** The whole log, newest first; one app's with `connCalls(app)`. */
export const connCalls = (app?: string): ConnCall[] => {
  let a: ConnCall[] = [];
  try {
    a = JSON.parse(ls().getItem(LOG) ?? "[]");
  } catch { /* a bad log reads as empty */ }
  return app ? a.filter((c) => c.app === app) : a;
};
const logCall = (app: string, account: string, op: string, ok: boolean, host?: string, bytes?: number) => {
  try {
    ls().setItem(LOG, JSON.stringify([{ app, account, op, at: Date.now(), ok, host, bytes }, ...connCalls()].slice(0, LOGMAX)));
  } catch { /* a full store just drops the entry */ }
};
/** The egress log as CSV (time, app, account, op, host, bytes, ok): what Settings › Privacy exports. Value-free like the log itself. */
export const connCsv = () => ["time,app,account,op,host,bytes,ok", ...connCalls().map((c) => [new Date(c.at).toISOString(), c.app, c.account, c.op, c.host ?? "", c.bytes ?? "", c.ok].join(","))].join("\n");
/** Drop one app's entries, or all; e.g. when an app is removed or from the Privacy view. */
export const forgetCalls = (app?: string) => {
  const rest = app ? connCalls().filter((c) => c.app !== app) : [];
  if (rest.length) ls().setItem(LOG, JSON.stringify(rest));
  else ls().removeItem(LOG);
};

// --- Privacy view assembly (N15): pure, so it is tested without the shell. The shell passes live logs in. ---
/** Who an app shares its data with (live share, Y13/P32): your role, the relay's host, and how many people are on it. */
export type ShareFacts = { role: Role; relay: string; members: number };
/** Everything the Privacy view shows for one app, from value-free logs only — no arguments, answers or tokens. */
export type AppPrivacy = { id: string; reads: Record<string, number>; calls: ConnCall[]; accounts: string[]; share: ShareFacts | null };
/** One app's reads this week, its connector/MCP calls (newest first), the distinct accounts it reached, and its live share. */
export function appPrivacy(id: string, reads: Record<string, number>, calls: ConnCall[], share: ShareFacts | null): AppPrivacy {
  const mine = calls.filter((c) => c.app === id);
  return { id, reads, calls: mine, accounts: [...new Set(mine.map((c) => c.account))], share };
}

// The built-in connectors (packages/runtime/builtins.ts): loaded the first time one is needed. A Utopia without that package has none.
let builtins: Promise<Record<string, Connector>> | undefined;
let load = async () => ((await import("./connectorPlugin")).restoreConnectors(), BUILT_INS); // with the packages you installed
export const builtIn = () => (builtins ??= load().then((b) => (known = b)));
let known: Record<string, Connector> = {}; // what builtIn() gave, for the Workflows picker (synchronous)
/** Tests: a fixed set of built-ins. */
export const setBuiltIns = (c: Record<string, Connector>) => ((load = async () => c), (builtins = undefined));

// MCP servers you added by hand (Settings → Connections): connectors with transport "mcp", keyed "mcp-<name>", their ops made from the
// server's tool list when you connect. Not secret (the token is in "conn"), so a setting that should sync (follow-up, ADR 0108).
const MINE = "utopia:mcpServers";
export const myServers = (): Connector[] => {
  try {
    const a = JSON.parse(ls().getItem(MINE) ?? "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
};
const myServer = (key: string) => myServers().find((s) => s.id === key);
/** The host of a webhook address you added (a server of yours that takes plain posts, not MCP), or "" for any other account. */
export const webhookHost = (key: string) => { const s = myServer(key); return s && s.transport !== "mcp" ? hostOf(s.base) : ""; };
/** Adds, replaces (same id) or removes (def null: its account too) a server of yours. */
export function setServer(id: string, def: Connector | null) {
  const next = [...myServers().filter((s) => s.id !== id), ...(def ? [def] : [])];
  if (next.length) ls().setItem(MINE, JSON.stringify(next));
  else ls().removeItem(MINE);
  if (!def) setCred(id, null);
}
/** Before an app's file changes or goes: its stored sign-ins not yet bound are bound to where the old file sent them, so a new file can't point them elsewhere. */
export const pinCreds = (app: string, list: unknown) => (Array.isArray(list) ? list : []).forEach((d: Connector | string) => {
  if (typeof d !== "object" || !d?.auth || typeof d.base !== "string") return;
  const k = `${app}.${d.id}`, c = cred(k);
  if (c && !c.to) setCred(k, { ...c, to: boundTo(d) });
});
/** A new server's id from its name: "mcp-<name>", made unique among yours. */
export const serverId = (name: string) => {
  const b = `mcp-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/^mcp-/, "") || "server"}`;
  let id = b;
  for (let i = 2; myServer(id); i++) id = `${b}-${i}`;
  return id;
};

/** The connectors an app lists in utopia.connectors, resolved: a built-in (or one of your servers) by id, or its own (an account of its own too). */
export async function usesOf(app: string, list: unknown): Promise<Use[]> {
  const b = await builtIn();
  return (Array.isArray(list) ? list : []).filter((x) => has("connectors", typeof x === "string" ? x : String((x as { id?: unknown })?.id))).flatMap((x): Use[] => { // a build can leave connectors out (build.ts)
    const def = typeof x === "string" ? (Object.hasOwn(b, x) ? b[x] : myServer(x)) : undefined;
    return def ? [{ key: x as string, def, own: false }] : typeof x !== "string" && !connectorProblems(x).length ? [{ key: `${app}.${(x as Connector).id}`, def: x as Connector, own: true }] : [];
  });
}

/** The relay set for sync (Settings → Storage), or "": it also forwards calls (`/fwd`) and takes webhooks (`/hook`). */
export const myRelay = (): string => {
  try {
    const r = trimSlash(String((JSON.parse(secret("sync")) as { relay?: unknown }).relay ?? "").trim());
    return /^https?:\/\//.test(r) && relayAllowed(r) ? r : ""; // your own relay passes calls on; the public Nostr relays (sync's default) can't
  } catch {
    return "";
  }
};
const VIA = "utopia:connRelay";
/** "Send through my relay" (Settings → Connections): per device. */
export const relayOn = () => ls().getItem(VIA) === "1";
export const setRelayOn = (on: boolean) => (on ? ls().setItem(VIA, "1") : ls().removeItem(VIA));
/** Where a call goes through: your relay, for a service that refuses browsers, in a browser, once you turned it on; else straight. */
export const relayFor = (def: Connector) => (def.browser === false && typeof document !== "undefined" && relayOn() && myRelay()) || undefined;

type Seen = { bytes?: number; moved?: Error };
/** `f0`, noting the size of what came. A post to a web address of yours (`hook`, its host) goes there or nowhere: followed, a redirect would hand item and key to another host, or lose the item and still answer 200. */
const watching = (hook: string, f0: typeof fetch, seen: Seen): typeof fetch => async (x, init) => {
  const r = await f0(x, hook ? { ...init, redirect: "manual" } : init);
  seen.bytes = (seen.bytes ?? 0) + Number(r.headers.get("content-length")) || undefined;
  if (hook && (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400))) throw (seen.moved = new Error(`${hook} wants it sent to another address, so it went no further: put the final address in Settings → Connections`)); // thrown: nobody after this follows it
  return r;
};
/** One call on an account, for `app` (an app id, or "workflows"): only once you connected it and allowed that app. */
export async function runAs(app: string, u: Use, op: string, args: Record<string, unknown>, f0: typeof fetch = (...x) => fetch(...x)) {
  const c = cred(u.key), a = u.def.auth, via = relayFor(u.def), host = hostOf(u.def.base);
  if (c?.to && c.to !== boundTo(u.def)) throw new UserError("Reconnect {name} in Settings → Connections: this app changed where it signs in", { name: u.def.name });
  if (!hostAllowed(u.def.base, app)) throw new UserError("Your administrator doesn't allow calls to {host}", { host });
  if (via && !relayAllowed(via)) throw new Error(w("Your administrator doesn't allow that relay"));
  const seen: Seen = {}, f = watching(webhookHost(u.key), f0, seen);
  if (!c && a.type !== "none") throw new Error(`Connect ${u.def.name} in Settings → Connections`);
  if (!appsFor(u.key).includes(app)) throw new Error(`Allow ${app === "workflows" ? "Workflows" : "this app"} to use ${u.def.name} in Settings → Connections`);
  try {
    // one attempted call (http or MCP, direct or via relay), logged value-free once it settles
    const out = c?.oauth
      ? await callSignedIn(u.def, op, args, c, (n) => setCred(u.key, { ...n, ...(c.to && { to: c.to }) }), f, via) // refreshed tokens are kept as they come
      : await callConnector(u.def, op, args, a.type === "google" ? { token: await googleAccess(c!.user ?? "", a.scopes!, u.def.name) } : c ?? {}, f, via);
    logCall(app, u.key, op, true, host, seen.bytes);
    return out;
  } catch (e) {
    logCall(app, u.key, op, false, host, seen.bytes);
    throw seen.moved ?? e;
  }
}

/** An app's `{"native": "connector", "args": {"use": "notion.search", …}}`: only a connector it lists. */
export async function runConnector(app: string, list: unknown, args: Record<string, unknown>, f?: typeof fetch) {
  const [id, op] = String(args.use ?? "").split("."), u = (await usesOf(app, list)).find((x) => x.def.id === id);
  if (!u || !op) throw new Error(`No connector ${String(args.use ?? "")} in this app`);
  const { use: _, ...rest } = args;
  return runAs(app, u, op, rest, f);
}

/** Every account there is to connect: the built-in connectors, your servers, then the ones installed apps bring (`apps`: id → utopia.connectors). */
export async function accounts(apps: Record<string, unknown>): Promise<(Use & { by: string[] })[]> {
  const b = { ...(await builtIn()), ...Object.fromEntries(myServers().map((s) => [s.id, s])) }, out = new Map<string, Use & { by: string[] }>(Object.entries(b).map(([k, def]) => [k, { key: k, def, own: false, by: [] }]));
  for (const [app, list] of Object.entries(apps)) for (const u of await usesOf(app, list)) (out.get(u.key) ?? out.set(u.key, { ...u, by: [] }).get(u.key)!).by.push(app);
  return [...out.values()];
}
/** Workflows: `connector:<account>/<op>`, the account's key (an app's own: "<app>.<id>") and the op. */
const workflowTarget = (u: Use, op: string) => `connector:${u.key}/${op}`;

/** An account by its key: a built-in connector, or an app's own ("<app>.<id>", read from that app's utopia.connectors). */
export async function accountOf(key: string, listOf: (app: string) => unknown): Promise<Use> {
  const [app, id] = key.includes(".") ? key.split(".") : ["", key];
  const def = app ? undefined : (await builtIn())[key] ?? myServer(key);
  const u = app ? (await usesOf(app, listOf(app))).find((x) => x.def.id === id && x.own) : def && { key, def, own: false };
  if (!u) throw new Error(`No connector ${key}`);
  return u;
}
/** The Workflows picker's connector targets: accounts you connected and let Workflows use, each op. Built-ins once loaded (startFlows loads them). `watch`: only ops that can be watched, as "<account>/<op>". */
export function workflowTargets(listOf: (app: string) => unknown, watch = false) {
  const top = (k: string) => known[k] ?? myServer(k);
  return Object.keys(grants()).filter((k) => appsFor(k).includes("workflows") && (cred(k) || top(k)?.auth.type === "none")).flatMap((key) => {
    const [app, id] = key.includes(".") ? key.split(".") : ["", key];
    const def = app ? (Array.isArray(listOf(app)) ? (listOf(app) as unknown[]) : []).find((c): c is Connector => !!c && typeof c === "object" && (c as Connector).id === id) : top(key);
    return def ? Object.entries(def.ops).filter(([, o]) => !watch || o.watch).map(([op, o]) => ({ label: `${def.icon ?? "🔌"} ${def.name} › ${o.name ?? op}`, value: watch ? `${key}/${op}` : workflowTarget({ key, def, own: !!app }, op) })) : [];
  });
}

/**
 * A Workflows rule `when: "connector"`: the op's items now, each with its id (the op's `watch.id`). `since` (ms): the last check,
 * given to the op's `watch.since` argument so the service sends only what changed since.
 */
export async function watchOnce(use: string, args: Record<string, unknown>, since: number | undefined, listOf: (app: string) => unknown, f?: typeof fetch) {
  const [key, op] = use.split("/"), u = await accountOf(key, listOf), w = u.def.ops[op]?.watch;
  if (!w) throw new Error(`${u.def.name} can't watch ${op}`);
  const got = await runAs("workflows", u, op, { ...args, ...(w.since && since && { [w.since]: new Date(since).toISOString() }) }, f);
  const id = (x: unknown) => w.id.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), x);
  return (Array.isArray(got) ? got : got == null ? [] : [got]).flatMap((x) => (id(x) == null ? [] : [{ id: String(id(x)), item: x }]));
}
