import { sha256 } from "@noble/hashes/sha2.js";
import { UserError } from "@utopia/util/say";
import { library } from "@utopia/util/libraryPort";
import { shaHex } from "@utopia/util/hash";
import { bytesToHex } from "@noble/curves/utils.js";
import brand from "../../brand.json";
import cat from "./toolcatalog.json";
import { b64 } from "@utopia/util/bytes";
import app from "../../app.json";
import { extraMirrors, fetchFirst } from "@utopia/runtime/mirrors";
import { follows, learn, signers, stolen, verify, type Signature } from "@utopia/spec/sign";
import { toolApps, type FileIO, type Shown } from "@utopia/runtime/toolhost";

/**
 * Tool code is not in the app. Each family of tools (packages/tools/families.ts, built on the `tools` branch) is one signed script:
 * the first time a tool of a family runs, it is fetched from the site (<base>/toolpack/), checked, kept for offline use, and run.
 * Checked = the index's signature verifies against the publisher key the app shipped with (catalog.json), and the script's sha256 is the one the index signed.
 * The tool list and each tool's family ship in the app (catalog.json, list.json), so tool apps show on the shelf before any download.
 */
type Family = { file: string; sha256: string; size: number; ids: string[] };
/** `minApp`: the oldest app this pack is for. `deny`: the kill switch, tools, whole families or catalog apps (by id) that must not run or be offered. Both are signed with the rest. */
export type Deny = { tools?: string[]; families?: string[]; catalog?: string[] };
type Index = { at: number; families: Record<string, Family>; minApp?: string; deny?: Deny; signature?: Signature; cosigs?: Signature[] };
export type Loaded = { ids: string[]; run(id: string, form: Record<string, unknown>, io: FileIO): Promise<Shown> };

/** The hosted web app: the custom domain, or <owner>.github.io/<repo>. */
const site = brand.domain ? `https://${brand.domain}` : `https://${brand.repo.split("/")[0]}.github.io/${brand.repo.split("/")[1]}`;
/** Where the tool files are: this site on the web, else the hosted web app. */
let base = process.env.EXPO_PUBLIC_TOOLS_BASE ?? (typeof document !== "undefined" && document.querySelector('meta[name="utopia-build"]') // the web build marks its page
  ? `${location.origin}${process.env.EXPO_BASE_URL ?? ""}`
  : site);
/** Tests and the dev server point this elsewhere. */
export const setToolBase = (b: string) => void (base = b.replace(/\/$/, ""));
/** Where to try, in order: the home site, then the mirrors. The signed index and sha256 make every origin equal. */
export const bases = () => [base, ...extraMirrors()];

/** The key this build's publisher signs with ("" in a build without one). */
export const PUBLISHER: string = cat.key;
/** The key that would take an installed app over: signed by someone else than its publisher, or, for an unsigned copy, by anyone but this build's publisher. "" when nobody new does. */
export const takesOver = (id: string, key?: string | null) => (key && library.get(id) && !follows(library.signer(id) || PUBLISHER, key) ? key : "");

/** The family a tool ships in; undefined for a tool that doesn't exist. */
export const familyOf = (id: string): string | undefined => (cat.fam as Record<string, string>)[id];

// Offline copies: the Cache API where there is one (web, and the phones' WebView), else this session's memory.
const mem = new Map<string, Response>();
const kept = async (url: string, res?: Response | null) => {
  try {
    const c = await caches.open("utopia-tools");
    if (res === null) return void (await c.delete(url));
    if (res) return void (await c.put(url, res.clone()));
    return (await c.match(url)) ?? undefined;
  } catch { return res === null ? void mem.delete(url) : res ? void mem.set(url, res.clone()) : mem.get(url)?.clone(); }
};
/** Network first (each origin in order), the kept copy when offline. `check` rejects an origin whose bytes are wrong, so the next one is tried. */
async function get(path: string, fresh = false, check?: (res: Response) => Promise<void>): Promise<Response> {
  const url = `${base}${path}`;
  try {
    const { res } = await fetchFirst(bases(), path, check, fresh);
    await kept(url, res);
    return res;
  } catch (e) {
    const old = await kept(url);
    if (old) return old;
    throw new Error(`Couldn't get the tools (${(e as Error).message}). They download the first time you use them; connect once and they work offline after that.`);
  }
}

const num = (v: string) => v.split(".").map((n) => parseInt(n, 10) || 0);
/** True when version `a` is older than `b` (dotted numbers). */
export const older = (a: string, b: string) => { const [x, y] = [num(a), num(b)]; for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0); return false; };

let current: Index | undefined;
/** True when the signed index (the one this session loaded) disables this tool, family or catalog app. */
export const denied = (kind: keyof Deny, id: string) => !!current?.deny?.[kind]?.includes(id);
/** Catalog app ids the signed index disables (empty when the index can't be had: the kill switch never blocks an offline first run). */
export const catalogDenied = (): Promise<Set<string>> => (toolApps().length ? toolIndex() : Promise.reject()).then((i) => new Set(i.deny?.catalog), () => new Set<string>());

/** Throws unless enough of the publishers this app shipped with signed the index. */
function trust(idx: Index): void {
  if (verify(idx) === false) throw new Error("The tools weren't signed by this app's publisher, so they were not loaded");
  learn(idx.signature?.keys);
  const pinned = [cat.key, ...((cat as { keys?: string[] }).keys ?? [])].filter(Boolean), need = (cat as { need?: number }).need ?? 1;
  const roots = new Set(signers(idx).filter((k) => !stolen(k)).flatMap((k) => pinned.filter((p) => follows(p, k))));
  if (roots.size < need) throw new Error("The tools weren't signed by this app's publisher, so they were not loaded");
}

/** The Windows and Linux app brings its own tools and no updater (ADR 0054): what was withdrawn since is on the site's list. Offline or slow: the last one seen. */
async function withdrawn(own: Index): Promise<Deny | undefined> {
  const url = `${site}/toolpack/index.json`, last = (await (await kept(url))?.json().catch(() => undefined)) as Index | undefined;
  const newer = fetchFirst([site, ...extraMirrors()], "/toolpack/index.json", async (r) => {
    const idx = (await r.json()) as Index;
    trust(idx);
    if (!(idx.at >= (last?.at ?? 0))) throw new Error("older_list");
  }, true).then(async ({ res }) => { await kept(url, res); return (await res.json()) as Index; }).catch(() => last);
  const now = await Promise.race([newer, new Promise<Index | undefined>((ok) => setTimeout(() => ok(last), 5000))]);
  return now && now.at >= own.at ? now.deny : own.deny;
}

/** The signed index of families. Throws unless it verifies against the key(s) this app shipped with: `need` distinct pinned publishers (a second signer) must have signed it. */
export async function toolIndex(fresh = false): Promise<Index> {
  // a 200 web page (a Wi-Fi sign-in, a proxy's own) is not the index: the next origin or the kept copy stands
  const whole = async (r: Response) => { if (!(await r.json().catch(() => null))?.families) throw new Error("not the tool list"); };
  const idx = (await (await get("/toolpack/index.json", fresh, whole)).json()) as Index;
  trust(idx);
  if (idx.minApp && older(app.expo.version, idx.minApp)) throw new Error(`These tools need Utopia ${idx.minApp} or newer. Update the app to use them.`);
  // No going back: an older index, even one validly signed, could bring back tools a later release fixed
  const seen = Number(globalThis.localStorage?.getItem("utopia:toolpack-at") ?? 0);
  if (!(idx.at >= seen)) throw new Error("These tools are older than ones this device already has, so they were not loaded");
  globalThis.localStorage?.setItem("utopia:toolpack-at", String(idx.at));
  if ("utopiaDesktop" in globalThis) idx.deny = await withdrawn(idx);
  return (current = idx);
}

// A script runs through a <script src> where the page has a content policy (it allows no eval and no blob scripts); the browser fetches it a second time, so the
// tag carries the checked hash as its integrity: the browser refuses any other bytes. Where there is no such policy (a phone's WebView) it runs from the checked text.
const run = (code: string, url: string, digest: Uint8Array) => typeof document !== "undefined" && document.querySelector('meta[http-equiv="Content-Security-Policy"]')
  ? new Promise<void>((ok, no) => void document.head.append(Object.assign(document.createElement("script"), { src: url, integrity: `sha256-${b64(digest)}`, crossOrigin: "anonymous", onload: () => ok(), onerror: () => no(new Error("The tools didn't load, or weren't the ones that were checked")) })))
  : void new Function(code)();

type Checked = { code: string; url: string; digest: Uint8Array };
const checked = new Map<string, Promise<Checked>>();
/** Fetches one family's script and checks it against the signed index (once per session): the bytes, and the URL they came from. */
export function checkFamily(fam: string): Promise<Checked> {
  const hit = checked.get(fam);
  if (hit) return hit;
  const p = (async () => {
    let idx = await toolIndex(), f = idx.families[fam], res: Response;
    if (!f) throw new Error(`No tools family ${fam}`);
    if (denied("families", fam)) throw new UserError(`The ${fam} tools were switched off by the publisher`);
    // an index the browser kept can name a script the site no longer has: ask for the current index once
    const fetchIt = () => get(`/toolpack/${f.file}`, false, async (r) => { if (shaHex(new Uint8Array(await r.arrayBuffer())) !== f.sha256) throw new UserError(`The ${fam} tools didn't match their signature, so they were not run`); });
    res = await fetchIt().catch(async (e) => { idx = await toolIndex(true); f = idx.families[fam]; if (!f) throw e; return fetchIt(); });
    const bytes = new Uint8Array(await res.arrayBuffer()), url = `${base}/toolpack/${f.file}`;
    const digest = sha256(bytes);
    if (bytesToHex(digest) !== f.sha256) { await kept(url, null); throw new UserError(`The ${fam} tools didn't match their signature, so they were not run`); }
    return { code: new TextDecoder().decode(bytes), url, digest };
  })();
  checked.set(fam, p);
  p.catch(() => checked.delete(fam)); // a failure (offline, first time) is retried on the next run
  return p;
}

const loaded = new Map<string, Promise<Loaded>>();
/** Fetches, checks and starts one family (once per session). */
export function loadFamily(fam: string): Promise<Loaded> {
  const hit = loaded.get(fam);
  if (hit) return hit;
  const p = (async () => {
    const reg = () => (globalThis as { __utopiaTools?: Record<string, Loaded> }).__utopiaTools?.[fam];
    const c = await checkFamily(fam);
    if (!reg()) await run(c.code, c.url, c.digest);
    const r = reg();
    if (!r) throw new UserError(`The ${fam} tools didn't start`);
    return r;
  })();
  loaded.set(fam, p);
  p.catch(() => loaded.delete(fam));
  return p;
}

/** Runs a tool from its family's script; null when there is no such tool. */
export const runRemote = (id: string, form: Record<string, unknown>, io: FileIO): Promise<Shown> | null => {
  const fam = familyOf(id);
  return fam ? loadFamily(fam).then((r) => { if (denied("tools", id)) throw new Error("This tool was switched off by the publisher"); return r.run(id, form, io); }) : null;
};

/** Frees one family's kept copy (its app was removed); it downloads again the next time something needs it. */
export async function dropFamily(fam: string): Promise<void> {
  const f = current?.families[fam];
  checked.delete(fam), loaded.delete(fam);
  if (f) await kept(`${base}/toolpack/${f.file}`, null);
}

/** First run on Wi-Fi: fetch and check every family once, so the tools work offline from then on. Quietly retries next launch when it can't. */
export async function preloadTools(onWifi: () => Promise<boolean> = wifi): Promise<boolean> {
  if (typeof caches === "undefined") return false; // a phone app: nothing here outlives the session, its tools run in a WebView with its own copy, and hashing 40 MB froze the app for seconds at a time on its first day
  const ls = globalThis.localStorage;
  if (ls?.getItem("utopia:tools-preloaded")) return false;
  try {
    if (!(await onWifi())) return false;
    const idx = await toolIndex(true);
    for (const fam of Object.keys(idx.families)) if (!denied("families", fam)) await checkFamily(fam);
    ls?.setItem("utopia:tools-preloaded", "1");
    return true;
  } catch { return false; }
}
const wifi = async () => { const s = await (await import("@react-native-community/netinfo")).default.fetch(); return s.type === "wifi" || s.type === "ethernet"; };
