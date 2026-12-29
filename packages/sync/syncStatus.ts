import { flatten, Past } from "@utopia/runtime/session/crdt";
import { since } from "@utopia/util/time";

/**
 * What state your data is in, for the indicator on an app and on Home and for Settings › Sync. Four states, one per app and one overall:
 *   device      saved on this device; changes wait for the next sync (or sync is off)
 *   uploaded    everything this device has was sent, and the last round worked
 *   waiting     could not go: offline, the relay's size limit, a pause the relay asked for, or an edit held back for a wrong clock
 *   conflicted  two devices changed the same thing; both versions are kept (the Conflicts screen)
 * Pure: device.ts keeps the facts (`Diag`), these functions say what they mean in plain words. Nothing here holds data, codes or addresses.
 */
export type SyncState = "device" | "uploaded" | "waiting" | "conflicted";
export type Why = "offline" | "limit" | "pause" | "format" | "held" | "closed" | "stopped" | "other";
export type Diag = {
  ok?: number; // last round that worked
  err?: { at: number; why: Why; msg: string }; // last failure, already in plain words
  held?: number; // when an edit was last held back for a clock that is ahead (crdt.ts onSkew)
  probe?: { at: number; up: boolean; ms: number }; // can the relay be reached at all
  via?: string; // the route that last worked
};
const KEY = "utopia:syncDiag";

/** A failure said plainly, and what to do about it. No codes, addresses or data: only what the person can act on. */
export function plain(e: unknown): { why: Why; msg: string } {
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (e instanceof Past) return { why: "format", msg: m };
  if (/took too long|network|fetch|offline|ENOTFOUND|ECONN|timed? ?out|unreachable|load failed/i.test(m)) return { why: "offline", msg: "Can't reach the relay. You may be offline or the relay may be down. Your changes are saved here and go when it is back." };
  if (/\b413\b|(size|MB) limit|too (large|big)/i.test(m)) return { why: "limit", msg: "The relay's size limit is reached, so new changes can't be sent. Your changes are saved here. Remove large items or use a relay with a higher limit." };
  if (/429|too many|slow down|rate.?limit/i.test(m)) return { why: "pause", msg: "The relay asked this device to slow down. Sync tries again by itself in a little while." };
  if (/update this device|newer|format|version/i.test(m)) return { why: "format", msg: "Another of your devices uses a newer sync format. Update this device to sync again." };
  // devicesync.ts says it whole, with what to do
  if (/^Sync has stopped on|removed from your devices/.test(m)) return { why: "stopped", msg: m };
  if (/closed|removed from/i.test(m)) return { why: "closed", msg: "This share was closed, or you were removed from it. Your copy stays on this device." };
  if (/\b5\d\d\b/.test(m)) return { why: "offline", msg: "The relay had a problem on its side. Your changes are saved here and go when it is back." };
  return { why: "other", msg: `Sync stopped: ${m.replace(/https?:\/\/\S+/g, "").replace(/\b[0-9a-f-]{16,}\b/gi, "").replace(/\s+/g, " ").trim().slice(0, 120) || "unknown problem"}.` };
}

export const diag = (): Diag => { try { return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "") ?? {}; } catch { return {}; } };
/** Notes a fact. A success clears the last failure (no longer true); a failure keeps when it last worked. */
export function note(f: { ok?: { via?: string }; err?: unknown; held?: true; probe?: { up: boolean; ms: number } }, now = Date.now()) {
  const d = diag(), next: Diag = { ...d };
  if (f.ok) { next.ok = now; next.via = f.ok.via ?? d.via; delete next.err; }
  if (f.err !== undefined) next.err = { at: now, ...plain(f.err) };
  if (f.held) next.held = now;
  if (f.probe) next.probe = { at: now, ...f.probe };
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(next)); } catch { /* a full disk: this is only an indicator */ }
}

const HELD = 864e5; // an edit held back keeps the state at "waiting" for a day after it last happened
export type Facts = { on: boolean; pending: number; conflicts: number; diag: Diag; now?: number };
/** The state, and when waiting, why. */
export function stateOf(f: Facts): { state: SyncState; why?: Why } {
  const now = f.now ?? Date.now();
  if (f.conflicts > 0) return { state: "conflicted" };
  if (!f.on) return { state: "device" };
  const { err, ok = 0 } = f.diag, failing = err && (err.at >= ok || ok > now); // a round that worked "later than now": the clock was set back since
  if (failing && err.why !== "closed") return { state: "waiting", why: err.why };
  if (f.diag.held && since(f.diag.held, now) < HELD) return { state: "waiting", why: "held" };
  return { state: f.pending > 0 || !f.diag.ok ? "device" : "uploaded" };
}

/** How many cells differ between two snapshots: what a sync would send. */
export function changes(now: unknown, base: unknown): number {
  const a = flatten((now ?? {}) as never), b = flatten((base ?? {}) as never);
  let n = 0;
  for (const [row, cells] of a) for (const [c, v] of Object.entries(cells)) if (b.get(row)?.[c] !== v) n++;
  for (const [row, cells] of b) for (const c of Object.keys(cells)) if (a.get(row)?.[c] === undefined) n++; // removed
  return n;
}
/** The part of a snapshot that is one app's. */
export const only = (s: { apps?: Record<string, unknown>; data?: Record<string, unknown> } | undefined, id: string) => ({ apps: { [id]: s?.apps?.[id] }, data: { [id]: s?.data?.[id] } });

/** What "Copy diagnostics" puts on the clipboard: states and counts only. No sync code, relay address, app names, ids or data. */
export function report(o: { state: SyncState; why?: Why; on: boolean; route: string; pending: number; conflicts: number; apps: number; diag: Diag; build?: string; now?: number }) {
  const now = o.now ?? Date.now(), ago = (t?: number) => (t ? `${Math.max(0, Math.round((now - t) / 6e4))} min ago` : "never");
  return [
    `Utopia sync diagnostics${o.build ? ` (${o.build})` : ""}`,
    `state: ${o.state}${o.why ? ` (${o.why})` : ""}`,
    `sync: ${o.on ? `on, route ${o.route || "none yet"}` : "off"}`,
    `apps: ${o.apps}`,
    `pending changes: ${o.pending}`,
    `conflicts: ${o.conflicts}`,
    `last success: ${ago(o.diag.ok)}`,
    `last error: ${o.diag.err ? `${o.diag.err.why}, ${ago(o.diag.err.at)}` : "none"}`,
    `held back for clock: ${o.diag.held ? ago(o.diag.held) : "no"}`,
    `relay reachable: ${o.diag.probe ? `${o.diag.probe.up ? "yes" : "no"} (${o.diag.probe.ms} ms, ${ago(o.diag.probe.at)})` : "not checked"}`,
  ].join("\n");
}

/** Changes waiting to go: zero when sync is off, since nothing is queued then (the count would only be edits since the last base, growing without bound). */
export const waiting = (on: boolean, n: number) => (on ? n : 0);
/** The one way sizes are written anywhere (Storage, Apps list): KB under 1 MB, MB under 1 GB, else GB. */
export const sizeText = (n: number) => (n < 1048576 ? `${Math.max(1, Math.ceil(n / 1024))} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);
