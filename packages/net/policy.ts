// What may use the network right now: per-network transfer policy, free-space preflight, captive-portal and thermal gates.
// Pure and injectable (the radios, disk and thermal sensors are the platform's); callers pass what they read.
import { netFetch } from "./fetch";
const fetch = netFetch("shell");

export type Link = { kind: "wifi" | "ethernet" | "cellular" | "none" | "unknown"; metered?: boolean; roaming?: boolean };
/** What a person chose: how big a transfer may be on a metered link ("ask" past `meteredLimit` bytes) and whether roaming may carry data. */
export type Policy = { metered: "allow" | "ask" | "never"; meteredLimit: number; roaming: "allow" | "ask" | "never" };
export const DEFAULT_POLICY: Policy = { metered: "ask", meteredLimit: 5_000_000, roaming: "never" };
export type Verdict = { go: true } | { go: false; ask: boolean; why: "offline" | "roaming" | "metered" };

/** Whether `bytes` may go over `link` under `policy`; `ask` says the person may still approve this one. Unmetered Wi-Fi and Ethernet always go; an unknown link is treated as metered, as on cellular. */
export function decide(link: Link, bytes: number, policy: Policy = DEFAULT_POLICY): Verdict {
  if (link.kind === "none") return { go: false, ask: false, why: "offline" };
  if (link.roaming && policy.roaming !== "allow") return { go: false, ask: policy.roaming === "ask", why: "roaming" };
  const metered = link.metered ?? (link.kind === "cellular" || link.kind === "unknown");
  if (!metered || policy.metered === "allow" || (policy.metered === "ask" && bytes <= policy.meteredLimit)) return { go: true };
  return { go: false, ask: policy.metered === "ask", why: "metered" };
}

/** Before a restore, tool pack or media download: does it fit? `margin` keeps some disk for the system (default 10% of the need, at least 50 MB). */
export function preflight(need: number, free: number, margin = Math.max(50_000_000, need * 0.1)): { ok: boolean; need: number; free: number; short: number } {
  const short = Math.max(0, Math.ceil(need + margin - free));
  return { ok: short === 0, need, free, short };
}

export type Reach = "online" | "captive" | "offline";
/**
 * Is this network really the internet? Fetches a URL that should answer 204 with no body (your relay's /health, or any generate_204 endpoint):
 * a hotel or café login page answers 200 with HTML or redirects, so it is "captive", and sync waits instead of sending sealed blobs to it.
 */
export async function reach(probe: string, get: typeof fetch = fetch, timeoutMs = 5000): Promise<Reach> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await get(probe, { redirect: "manual", signal: ctl.signal, cache: "no-store" });
    return r.status === 204 || (r.status === 200 && (r.headers.get("content-length") === "0" || r.headers.get("x-utopia") !== null)) ? "online" : "captive";
  } catch {
    return "offline";
  } finally {
    clearTimeout(t);
  }
}

/** iOS ProcessInfo thermalState / Android PowerManager thermal status, by name. */
type Thermal = "nominal" | "fair" | "serious" | "critical";
const ORDER: Thermal[] = ["nominal", "fair", "serious", "critical"];
/** Heavy work (indexing, OCR, AI, big sync) pauses at "serious"; light work only at "critical". An unknown reading never blocks. */
export const mayWork = (state: unknown, heavy = true): boolean => { const i = ORDER.indexOf(state as Thermal); return i < 0 || i < (heavy ? 2 : 3); };
