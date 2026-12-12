import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/curves/utils.js";
import brand from "../../brand.json";
import cat from "../../packages/tools/catalog.json";
import { follows, learn, stolen, verify, type Signature } from "./sign";
import type { FileIO, Shown } from "./toolhost";

/**
 * Tool code is not in the app. Each family of tools (packages/tools/families.ts, built on the `tools` branch) is one signed script:
 * the first time a tool of a family runs, it is fetched from the site (<base>/toolpack/), checked, kept for offline use, and run.
 * Checked = the index's signature verifies against the publisher key the app shipped with (catalog.json), and the script's sha256 is the one the index signed.
 * The tool list and each tool's family ship in the app (catalog.json, list.json), so tool apps show on the shelf before any download.
 */
type Family = { file: string; sha256: string; size: number; ids: string[] };
type Index = { at: number; families: Record<string, Family>; signature?: Signature };
export type Loaded = { ids: string[]; run(id: string, form: Record<string, unknown>, io: FileIO): Promise<Shown> };

/** Where the tool files are: this site on the web, else the hosted web app (the custom domain, or <owner>.github.io/<repo>). */
let base = process.env.EXPO_PUBLIC_TOOLS_BASE ?? (typeof document !== "undefined" && document.querySelector('meta[name="utopia-build"]') // the web build marks its page
  ? `${location.origin}${process.env.EXPO_BASE_URL ?? ""}`
  : brand.domain ? `https://${brand.domain}` : `https://${brand.repo.split("/")[0]}.github.io/${brand.repo.split("/")[1]}`);
/** Tests and the dev server point this elsewhere. */
export const setToolBase = (b: string) => void (base = b.replace(/\/$/, ""));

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
/** Network first, the kept copy when offline. */
async function get(url: string, fresh = false): Promise<Response> {
  try {
    const res = await fetch(fresh ? `${url}?r=${Date.now()}` : url);
    if (!res.ok) throw new Error(`${res.status}`);
    await kept(url, res);
    return res;
  } catch (e) {
    const old = await kept(url);
    if (old) return old;
    throw new Error(`Couldn't get the tools (${(e as Error).message}). They download the first time you use them; connect once and they work offline after that.`);
  }
}

/** The signed index of families. Throws unless it verifies against the key this app shipped with. */
export async function toolIndex(fresh = false): Promise<Index> {
  const idx = (await (await get(`${base}/toolpack/index.json`, fresh)).json()) as Index;
  const signer = verify(idx);
  learn(idx.signature?.keys);
  if (!signer || !cat.key || stolen(signer) || !follows(cat.key, signer)) throw new Error("The tools weren't signed by this app's publisher, so they were not loaded");
  // No going back: an older index, even one validly signed, could bring back tools a later release fixed
  const seen = Number(globalThis.localStorage?.getItem("utopia:toolpack-at") ?? 0);
  if (!(idx.at >= seen)) throw new Error("These tools are older than ones this device already has, so they were not loaded");
  globalThis.localStorage?.setItem("utopia:toolpack-at", String(idx.at));
  return idx;
}

// A script of the site's own origin runs through a <script src> (the page's content policy has no eval and no blob scripts); where there is no such policy (a phone's
// WebView) it runs from the checked text. Either way the code is the bytes that were checked.
const run = (code: string, url: string) => typeof document !== "undefined" && document.querySelector('meta[http-equiv="Content-Security-Policy"]')
  ? new Promise<void>((ok, no) => void document.head.append(Object.assign(document.createElement("script"), { src: url, onload: () => ok(), onerror: () => no(new Error("The tools didn't load")) })))
  : void new Function(code)();

const loaded = new Map<string, Promise<Loaded>>();
/** Fetches, checks and starts one family (once per session). */
export function loadFamily(fam: string): Promise<Loaded> {
  const hit = loaded.get(fam);
  if (hit) return hit;
  const p = (async () => {
    const reg = () => (globalThis as { __utopiaTools?: Record<string, Loaded> }).__utopiaTools?.[fam];
    let idx = await toolIndex(), f = idx.families[fam], res: Response | undefined;
    if (!f) throw new Error(`No tools family ${fam}`);
    // an index the browser kept can name a script the site no longer has: ask for the current index once
    res = await get(`${base}/toolpack/${f.file}`).catch(async (e) => { idx = await toolIndex(true); f = idx.families[fam]; if (!f) throw e; return get(`${base}/toolpack/${f.file}`); });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytesToHex(sha256(bytes)) !== f.sha256) { await kept(`${base}/toolpack/${f.file}`, null); throw new Error(`The ${fam} tools didn't match their signature, so they were not run`); }
    if (!reg()) await run(new TextDecoder().decode(bytes), `${base}/toolpack/${f.file}`);
    const r = reg();
    if (!r) throw new Error(`The ${fam} tools didn't start`);
    return r;
  })();
  loaded.set(fam, p);
  p.catch(() => loaded.delete(fam)); // a failure (offline, first time) is retried on the next run
  return p;
}

/** Runs a tool from its family's script; null when there is no such tool. */
export const runRemote = (id: string, form: Record<string, unknown>, io: FileIO): Promise<Shown> | null => {
  const fam = familyOf(id);
  return fam ? loadFamily(fam).then((r) => r.run(id, form, io)) : null;
};
