import { fingerprint, verify, type Signature } from "./sign";

// What a custom build allows (docs/guide/custom-builds.md). `npm run build:custom` signs the build profile's manifest and puts it in
// EXPO_PUBLIC_UTOPIA_BUILD, which Expo inlines into the bundle. No manifest = a stock build, nothing limited. Everything here only
// restricts: it cannot turn on what the user or an app has not allowed, and the permission prompt, signing and encryption are not its business.
export type Manifest = {
  v: 1; name: string; about?: string;
  /** Allow-lists: a group that is absent allows everything in it. */
  features: { natives?: string[]; connectors?: string[]; sync?: string[]; ai?: string[] };
  apps?: string[];
  limits: { egress?: string[]; storageMB?: number; maxApps?: number; aiPerDay?: number; actionsPerRun?: number };
  controls: { deny?: string[]; relays?: string[]; sources?: string[] };
  extensions?: Record<string, unknown>;
};
export type Signed = Manifest & { signature?: Signature };

let seen = "", cached: Signed | null = null;
/** The build's manifest, or null for a stock build (or one whose manifest isn't readable: then nothing is limited, as in a stock build). */
export function manifest(): Signed | null {
  const raw = process.env.EXPO_PUBLIC_UTOPIA_BUILD ?? "";
  if (raw === seen) return cached;
  seen = raw;
  try {
    const m = JSON.parse(raw) as Signed;
    cached = m?.v === 1 && typeof m.name === "string" && m.features && m.limits && m.controls ? m : null;
  } catch {
    cached = null;
  }
  return cached;
}

/** Is `id` in this build's `group`? (absent group = all) */
export const has = (group: keyof Manifest["features"], id: string) => !manifest()?.features[group] || manifest()!.features[group]!.includes(id);
export const limit = <K extends keyof Manifest["limits"]>(k: K): Manifest["limits"][K] => manifest()?.limits[k];
/** An installable app: the shell's own apps (sys-*) and any listed, or all when the build lists none. */
export const appAllowed = (id: string) => !manifest()?.apps || id.startsWith("sys-") || manifest()!.apps!.includes(id);

const hostOf = (u: string) => { try { return new URL(u.includes("://") ? u : `https://${u}`).hostname.toLowerCase(); } catch { return u.toLowerCase(); } };
/** A host (or link) is listed when it equals an entry or is a subdomain of one; no list = any. */
const within = (list: string[] | undefined, url: string) => !list || list.some((e) => { const h = hostOf(e), x = hostOf(url); return x === h || x.endsWith(`.${h}`); });
/** The build's limits in the shape of an admin policy file (policy.ts), which applies them with its own: egress hosts, denied permissions, pinned relays and catalogs. */
export const buildPolicy = (): { hosts?: string[]; deny?: string[]; relays?: string[]; sources?: string[] } => { const m = manifest(); return m ? { hosts: m.limits.egress, deny: m.controls.deny, relays: m.controls.relays, sources: m.controls.sources } : {}; };

/** Wraps fetch so a build with an egress list reaches only those hosts (and the page's own origin on the web). One place covers connectors, AI, relays and catalogs. */
export function guardFetch() {
  const real = globalThis.fetch;
  if ((real as { guarded?: boolean }).guarded) return;
  const guarded = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const list = manifest()?.limits.egress, url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (list && /^(https?|wss?):/i.test(url) && !(typeof location !== "undefined" && url.startsWith(location.origin)) && !within(list, url)) return Promise.reject(new Error(`This build only reaches ${list.length ? list.join(", ") : "no network hosts"}: ${hostOf(url)} is not one of them`));
    return real(input, init);
  }) as typeof fetch & { guarded?: boolean };
  guarded.guarded = true;
  globalThis.fetch = guarded;
}

/** AI requests today, per device (a day = the local date): counts up on use, never leaves the device. */
export function aiUsed(now = Date.now()): boolean {
  const cap = limit("aiPerDay");
  if (cap === undefined) return true;
  const k = `utopia:aiday:${new Date(now).toLocaleDateString("en-CA")}`, n = Number(globalThis.localStorage?.getItem(k) ?? 0);
  if (n >= cap) return false;
  globalThis.localStorage?.setItem(k, String(n + 1));
  return true;
}

/** The lines Settings › Diagnostics shows: who made this build and what it allows. [] for a stock build. */
export function about(): { name: string; lines: string[] } | null {
  const m = manifest();
  if (!m) return null;
  const by = m.signature ? verify(m as never) : null, f = m.features;
  const g = (k: keyof Manifest["features"]) => (f[k] ? f[k]!.join(", ") || "none" : "");
  const lim = Object.entries(m.limits).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join("/") || "none" : v}`);
  const off = [f.natives && `phone: ${g("natives")}`, f.sync && `sync: ${g("sync")}`, f.ai && `AI: ${g("ai")}`, f.connectors && `connectors: ${g("connectors")}`, m.apps && `apps: ${m.apps.join(", ")}`].filter(Boolean) as string[];
  return { name: m.name, lines: [by ? `signed ${fingerprint(by)}` : by === false ? "signature does not match" : "unsigned", ...(off.length ? [`only ${off.join("; ")}`] : []), ...(lim.length ? [`limits ${lim.join("; ")}`] : []), ...(m.controls.deny?.length ? [`no ${m.controls.deny.join(", ")}`] : [])] };
}
