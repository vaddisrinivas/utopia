import { fingerprint, verify, type Signature } from "@utopia/spec/sign";
import { localDay } from "@utopia/util/date";

// What a custom build allows (docs/guide/custom-builds.md). `npm run build:custom` signs the build profile's manifest and puts it in
// EXPO_PUBLIC_UTOPIA_BUILD, which Expo inlines into the bundle. No manifest = a stock build, nothing limited. Everything here only
// restricts: it cannot turn on what the user or an app has not allowed, and the permission prompt, signing and encryption are not its business.
export type Manifest = {
  v: 1; name: string; about?: string;
  /** Allow-lists: a group that is absent allows everything in it. */
  features: { natives?: string[]; connectors?: string[]; sync?: string[]; ai?: string[] };
  apps?: string[];
  limits: { egress?: string[]; storageMB?: number; maxApps?: number; aiPerDay?: number; actionsPerRun?: number; fileKB?: number; bridgeKB?: number };
  /** What a new install starts with (the person can change both): the language code and the sync relay address. */
  defaults?: { locale?: string; relay?: string };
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
/** A stock size limit, or the lower one this build sets. */
export const lower = (k: "fileKB" | "bridgeKB", stock: number) => Math.min(stock, limit(k) ?? stock);
/** An installable app: any listed, or all when the build lists none. */
export const appAllowed = (id: string) => !manifest()?.apps || manifest()!.apps!.includes(id);

export const hostOf = (u: string) => { try { return new URL(u.includes("://") ? u : `https://${u}`).hostname.toLowerCase(); } catch { return u.toLowerCase(); } };
/** A host (or link) is listed when it equals an entry or is a subdomain of one; no list = any. */
const within = (list: string[] | undefined, url: string) => !list || list.some((e) => { const h = hostOf(e), x = hostOf(url); return x === h || x.endsWith(`.${h}`); });
/** The build's limits in the shape of an admin policy file (policy.ts), which applies them with its own: egress hosts, denied permissions, pinned relays and catalogs. */
export const buildPolicy = (): { hosts?: string[]; deny?: string[]; relays?: string[]; sources?: string[] } => { const m = manifest(); return m ? { hosts: m.limits.egress, deny: m.controls.deny, relays: m.controls.relays, sources: m.controls.sources } : {}; };

/** AI requests today, per device (a day = the local date): counts up on use, never leaves the device. */
export function aiUsed(now = Date.now()): boolean {
  const cap = limit("aiPerDay");
  if (cap === undefined) return true;
  const k = `utopia:aiday:${localDay(now)}`, n = Number(globalThis.localStorage?.getItem(k) ?? 0);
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
