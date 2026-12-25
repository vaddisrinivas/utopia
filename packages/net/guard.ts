// Workflow safety, kept apart from the engine so each rule can be tested alone:
//  1. what a workflow needs (apps, hosts) and the person's one-time approval, which any change to it voids (a fingerprint);
//  2. irreversible steps (send, pay, post, delete) need a standing approval the person can see and revoke;
//  3. budgets: runs per minute/hour per workflow and per trigger kind, steps and time per run;
//  4. incoming webhooks: HMAC signature, replay window, size limit.
import { hmac } from "@noble/hashes/hmac.js";
import { shaHex } from "@utopia/util/hash";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { UserError } from "@utopia/util/say";
import { LIMITS, bytesOf } from "@utopia/spec/src/format";
import { isObj } from "@utopia/util/obj";
import { ls } from "@utopia/util/store";
import { saveFailed } from "./failed";

type Rec = Record<string, unknown>;
const read = <T,>(k: string, d: T): T => { const raw = ls().getItem(k); if (raw == null) return d; try { return JSON.parse(raw) as T; } catch { return d; } };

// ---- 1. needs and approval ----
const COSMETIC = ["name", "alias", "ui", "enabled", "device", "id", "from", "initial_state"]; // changing these needs no new approval
/** Everything about a workflow that changes what it does, as a short hash. */
export const fingerprint = (f: Rec): string => shaHex(new TextEncoder().encode(JSON.stringify(strip(f))), 16);
const strip = (v: unknown, top = true): unknown => Array.isArray(v) ? v.map((x) => strip(x, false)) : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !(top && COSMETIC.includes(k))).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, strip(x, false)])) : v;

const SEND = /(^|[._/-])(send|pay|charge|transfer|post|publish|tweet|email|sms|text|message|purchase|order|refund|delete|remove|erase|wipe|clear|reset)/i;
/** True when a step's target (an app/action, a connector op) can't be taken back once it ran. */
export const irreversible = (name: string) => SEND.test(name);
export type Needs = { apps: string[]; hosts: string[]; runs: string[]; irreversible: string[] };

/** What a workflow runs and reaches: the apps and actions it calls, the hosts it names, and which of those can't be undone. */
export function needs(f: Rec): Needs {
  const runs = new Set<string>(), hosts = new Set<string>();
  const walk = (v: unknown, key = "", sib: Rec = {}): void => {
    if (typeof v === "string") {
      if ((key === "run" || key === "then" || key === "command" || (key === "target" && sib.action !== "add_item"))) runs.add(v);
      for (const m of v.matchAll(/https?:\/\/([^/\s"']+)/g)) hosts.add(m[1].toLowerCase());
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key, sib));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) walk(x, k, v);
  };
  walk(strip(f));
  const rs = [...runs];
  return { apps: [...new Set(rs.map((r) => r.split(/[/.]/)[0]).filter(Boolean))], hosts: [...hosts], runs: rs, irreversible: rs.filter(irreversible) };
}

const OK = "utopia:flowOK", STAND = "utopia:flowStanding";
type Book = Record<string, string>; // workflow id → the fingerprint the person approved
/** Is there an approval book yet? Before it, nothing is held (older workflows are adopted when the engine starts). */
const booked = () => ls().getItem(OK) !== null;
/** The person approved this workflow as it is now; `standing` also lets its irreversible steps run unasked. */
export function approve(f: Rec, standing = false) {
  const id = String(f.id), fp = fingerprint(f);
  ls().setItem(OK, JSON.stringify({ ...read<Book>(OK, {}), [id]: fp }));
  if (standing && needs(f).irreversible.length) ls().setItem(STAND, JSON.stringify({ ...read<Book>(STAND, {}), [id]: fp }));
}
/** Before the first approval here: every workflow already there is approved as it is, so nothing the person set up stops. One from outside still waits. `close`: the book is there from now on, even with nothing in it. */
export function adopt(flows: Rec[], close = false) {
  if (!booked()) flows.forEach((f) => f.from || approve(f, true));
  if (close && !booked()) ls().setItem(OK, "{}");
}
/** A workflow that came from outside (`from`) or was changed since the person approved it waits for review and doesn't run. */
export function held(f: Rec): boolean {
  if (!booked() && !f.from) return false;
  return read<Book>(OK, {})[String(f.id)] !== fingerprint(f);
}
/** May this workflow's irreversible steps run without asking? Only on the exact version the person gave a standing approval. */
export const standing = (f: Rec) => read<Book>(STAND, {})[String(f.id)] === fingerprint(f);
/** The standing approvals the person can see: workflow ids that may send, pay, post or delete unasked. */
export const standings = (): string[] => Object.keys(read<Book>(STAND, {}));
export function revoke(id: string) {
  for (const k of [STAND, OK]) { const b = read<Book>(k, {}); delete b[id]; ls().setItem(k, JSON.stringify(b)); }
}
/** In words, what a held workflow would do: for the review before it is approved. */
export function reviewLines(f: Rec): string[] {
  const n = needs(f);
  return [...(n.apps.length ? [`Uses: ${n.apps.join(", ")}`] : []), ...(n.hosts.length ? [`Reaches: ${n.hosts.join(", ")}`] : []), ...(n.irreversible.length ? [`Can't be undone: ${n.irreversible.join(", ")}`] : [])];
}

// ---- 3. budgets ----
const hits = new Map<string, number[]>();
/** Records one run for each key; false when any is over its limit in the last minute or hour (the run is skipped, so storms and loops can't run away). */
export function allow(keys: Record<string, [perMinute: number, perHour: number]>, now = Date.now()): boolean {
  const over = Object.entries(keys).some(([k, [m, h]]) => {
    const l = (hits.get(k) ?? []).filter((t) => now - t < 3_600_000);
    hits.set(k, l);
    return l.filter((t) => now - t < 60_000).length >= m || l.length >= h;
  });
  if (!over) for (const k of Object.keys(keys)) hits.get(k)!.push(now);
  return !over;
}
export const resetBudgets = () => hits.clear();
/** A run's own budget: steps and time. `tick()` throws when spent. */
export class Meter {
  n = 0;
  readonly end: number;
  constructor(readonly steps = 500, ms = 5 * 60_000, now = Date.now()) { this.end = now + ms; }
  tick(now = Date.now()) {
    if (++this.n > this.steps) throw new Error(`Stopped: more than ${this.steps} steps in one run`);
    if (now > this.end) throw new UserError("Stopped: this run took too long");
  }
}

// ---- 4. incoming webhooks ----
export const MAX_HOOK = bytesOf(LIMITS.hookKB), WINDOW = 5 * 60_000, HELD = 3 * 864e5; // HELD: the longest a relay keeps a post
const sigOf = (secret: string, ts: number, rest: string) => bytesToHex(hmac(sha256, new TextEncoder().encode(secret), new TextEncoder().encode(`${ts}.${rest}`)));
/** What a poster adds to its JSON to sign it: `ts` (ms) and `sig`, the HMAC-SHA256 (hex) of "ts.<the rest of the JSON>" under the hook's secret. */
export const signHook = (secret: string, body: Rec, ts = Date.now()) => ({ ...body, ts, sig: sigOf(secret, ts, JSON.stringify(body)) });
let taken: [string, number][] = [];
const SIGS = "utopia:hookSigs"; // signatures taken, [sig, ts]: kept on disk for as long as a copy of the post could still pass
/**
 * The payload when it is signed correctly, fresh and new; otherwise why not. Unsigned, stale, replayed and oversize posts are refused.
 * Fresh: `ts` within 5 minutes of `arrived` (when the relay got it), and no older than the relay keeps a post, whatever it says.
 */
export function verifyHook(secret: string, text: string, now = Date.now(), arrived = now): { ok: true; body: Rec } | { ok: false; why: string } {
  if (text.length > MAX_HOOK) return { ok: false, why: "too big" };
  let o: unknown;
  try { o = JSON.parse(text); } catch { return { ok: false, why: "not signed" }; }
  if (!isObj(o) || typeof o.sig !== "string" || typeof o.ts !== "number") return { ok: false, why: "not signed" };
  const { sig, ts, ...rest } = o as Rec & { sig: string; ts: number };
  if (Math.abs(arrived - ts) > WINDOW || now - ts > HELD + WINDOW) return { ok: false, why: "too old" };
  if (sig !== sigOf(secret, ts, JSON.stringify(rest))) return { ok: false, why: "bad signature" };
  const disk = ls() as Storage | undefined; // a relay running a job has none: memory only, as before
  const seen = (disk ? read(SIGS, taken) : taken).filter(([, t]) => now - t <= HELD + WINDOW);
  if (seen.some(([k]) => k === sig) || taken.some(([k]) => k === sig)) return { ok: false, why: "replayed" }; // `taken`: what a full store didn't keep
  taken = [...seen, [sig, ts] as [string, number]].slice(-5000);
  try { disk?.setItem(SIGS, JSON.stringify(taken)); } catch (e) { saveFailed(e); } // a full store must not lose the post: the banner says so
  return { ok: true, body: rest };
}
