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
/** Everything about a workflow that changes what it does, as a short hash. "" for one nested too deep to read: it is never approved. */
export const fingerprint = (f: Rec): string => { try { return shaHex(new TextEncoder().encode(JSON.stringify(strip(f))), 16); } catch { return ""; } };
const agreed = (book: string, f: Rec) => { const fp = fingerprint(f); return !!fp && read<Book>(book, {})[String(f.id)] === fp; };
const strip = (v: unknown, top = true): unknown => Array.isArray(v) ? v.map((x) => strip(x, false)) : isObj(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !(top && COSMETIC.includes(k))).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, strip(x, false)])) : v;

const SEND = /(^|[._/-])(send|pay|charge|transfer|post|publish|tweet|email|sms|text|message|purchase|order|refund|delete|remove|erase|wipe|clear|reset|purge|discard(?!_?timer$)|empty_?(?:trash|bin))/i;
/** The same inside a name written as one word: bulkDelete, autoSend; not pickPayer. */
const INSIDE = /[a-z\d](?:Delete|Remove|Erase|Wipe|Clear|Reset|Purge|Discard(?!Timer$)|Empty(?:Trash|Bin)|Send|Publish|Refund|Transfer|Purchase|(?:Pay|Post)(?![a-z]))/;
/** True when a step's target (an app/action, a connector op) can't be taken back once it ran. */
export const irreversible = (name: string) => SEND.test(name) || INSIDE.test(name);
export type Needs = { apps: string[]; hosts: string[]; runs: string[]; irreversible: string[] };

/** A rule as the engine runs it: one per trigger, each step in one form. The engine (runner/flows.ts) sets it, so what is asked and shown here is what will run, however it was written. */
let expand = (f: Rec): Rec[] => [f];
export const setExpand = (e: typeof expand) => void (expand = e);
const recs = (v: unknown): Rec[] => (Array.isArray(v) ? v.flatMap(recs) : isObj(v) ? [v] : []);
/** A rule and every step in it, also those inside a branch, a repeat or parallel. */
const stepsIn = (s: Rec): Rec[] => [s, ...recs([s.steps, s.do, s.else, isObj(s.repeat) && s.repeat.do, s.parallel]).flatMap(stepsIn)];

/** What a workflow runs and reaches: the apps and actions it calls, the hosts it names, and which of those can't be undone. */
export const needs = (f: Rec): Needs => needsOf(expand(f));
/** The same of rules already as the engine runs them. */
export function needsOf(fs: Rec[]): Needs {
  const runs = [...new Set(fs.flatMap(stepsIn).flatMap((s) => [s.then, s.run, s.command]))].filter((r): r is string => typeof r === "string" && !!r && r !== "notify" && r !== "speak");
  const hosts = [...(JSON.stringify(fs.map((f) => strip(f))) ?? "").matchAll(/https?:\/\/([^/\s"'\\]+)/g)].map((m) => m[1].toLowerCase());
  return { apps: [...new Set(runs.filter((r) => !r.startsWith("connector:")).map((r) => r.split(/[/.]/)[0]).filter(Boolean))], hosts: [...new Set(hosts)], runs, irreversible: runs.filter(irreversible) };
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
  return !agreed(OK, f);
}
/** May this workflow's irreversible steps run without asking? Only on the exact version the person gave a standing approval. */
export const standing = (f: Rec) => agreed(STAND, f);
/** Has it steps that can't be undone, with no standing approval for them (also when what counts as such grew since the person approved it)? They stop until the person approves. */
export const withheld = (f: Rec) => !standing(f) && needs(f).irreversible.length > 0;
/** The standing approvals the person can see: workflow ids that may send, pay, post or delete unasked. */
export const standings = (): string[] => Object.keys(read<Book>(STAND, {}));
export function revoke(id: string) {
  for (const k of [STAND, OK]) { const b = read<Book>(k, {}); delete b[id]; ls().setItem(k, JSON.stringify(b)); }
}
const short = (s: string) => (s.length > 200 ? `${s.slice(0, 200)}… ${s.length - 200} more` : s);
/** A name as it is, but blanks and letters from outside ASCII spelled out: two that look alike read differently. */
const plain = (v: unknown) => short(JSON.stringify(typeof v === "string" ? v : JSON.stringify(v) ?? "").slice(1, -1).replace(/[^\x21-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
const fields = (o: unknown) => {
  const l = Object.entries(Object(o ?? {})).filter(([, v]) => v !== undefined), more = l.length - 20;
  return l.length ? ` (${l.slice(0, 20).map(([k, v]) => `${short(JSON.stringify(k))}: ${short(JSON.stringify(v))}`).join(", ")}${more > 0 ? `, … ${more} more fields` : ""})` : "";
};
/** Where a step sends to (`hostOf` its account) and which hook, with each field as it is written. */
const sends = (to: string, o: unknown, hostOf: (key: string) => string) => {
  const host = hostOf(to.split("/")[0]), { hook, ...rest } = Object(o) as Rec;
  return host ? `Sends to: ${host}, hook "${plain(hook)}"${fields(rest)}` : `Sends to: ${plain(to)}${fields(o)}`;
};
/** One step (or a rule's own fields) in words: all it does, with what. */
const said = (s: Rec, hostOf: (key: string) => string): string[] => {
  const then = String(s.then ?? ""), poll = isObj(s.poll) ? s.poll : {}, say = then === "notify" || then === "speak";
  return ([
    [then.startsWith("connector:"), () => sends(then.slice(10), s.item ?? { text: "the item's text" }, hostOf)],
    [say, () => `Says: ${then}${fields({ title: s.title, text: s.text })}`],
    [then && !say && !then.startsWith("connector:"), () => `Adds to: ${plain(then)}${fields(s.item)}`],
    [s.run, () => `Runs: ${plain(s.run)}${fields(s.args)}`],
    [s.command, () => `Runs the command: ${plain(s.command)}${fields(s.args)}`],
    [fields(s.set), () => `Changes the item${fields(s.set)}`],
    [fields(s.variables), () => `Where${fields(s.variables)}`],
    [s.use, () => sends(String(s.use), s.args, hostOf)],
    [poll.url, () => `Reads: "${plain(poll.url)}"`],
    [poll.use, () => sends(String(poll.use), poll.args, hostOf)],
  ] as [unknown, () => string][]).flatMap(([on, line]) => (on ? [line()] : []));
};
/** In words, what a workflow does: for the review before it is approved. From the rule as it will run, so nothing can run that isn't here. */
export function reviewLines(f: Rec, hostOf: (key: string) => string = () => ""): string[] {
  const fs = expand(f), n = needsOf(fs), from = fs.flatMap((r) => [r.topic, r.on]).filter((x) => /[/.]/.test(String(x ?? "")));
  const lines = [...(from.length ? [`Starts from: ${from.map(plain).join(", ")}`] : []), ...fs.flatMap(stepsIn).flatMap((s) => said(s, hostOf)), ...(n.hosts.length ? [`Reaches: ${n.hosts.map(plain).join(", ")}`] : []), ...(n.irreversible.length ? [`Can't be undone: ${n.irreversible.map(plain).join(", ")}`] : [])];
  const first = (l: string) => (l.startsWith("Sends to") ? 0 : l.startsWith("Where") ? 1 : 2); // who gets it, and the names that may pick them, before all else
  return [...new Set(lines.sort((a, b) => first(a) - first(b)).map((l) => l.replace(/[\s\p{Cf}]+/gu, " ")))]; // one line each: a name can't draw a line of its own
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
