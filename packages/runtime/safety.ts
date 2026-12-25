// Safety rules for AI agents (ADR 0065): what runs unattended, usage limits, an audit trail, and undo. One gate, called by execute() for `ai` and `job`
// callers and by the assistant's tool loop. Limits live in the config doc under `agent` (config.write "agent.callsPerDay" etc.); nothing leaves the device.
import { readConfig } from "./appsettingsConfig";
import { spendOf } from "./spend";
import { hash32 } from "@utopia/util/hash";
import { library } from "@utopia/util/libraryPort";
import { tryParse } from "@utopia/util/json";
import { ls } from "@utopia/util/store";

/** `agent` in the config doc: callsPerDay (default 500), monthlyCost in $ (none), unattended (capability globs a job may run; reads always may). */
type Rules = { callsPerDay?: number; monthlyCost?: number; unattended?: string[] };
/** A kept version to go back to; `now` marks the app's data as the agent's last change from this point left it. */
type Point = { app: string; at: number; now?: string };
export type Entry = { at: number; who: string; cap: string; ok: boolean; why?: string; undo?: Point };
const KEY = "utopia:agentlog", MAX = 200, DAY = 86_400_000;
const rules = (): Rules => (readConfig("agent") as Rules | undefined) ?? {};
const READS = /^(data\.(read|query|aggregate)|file\.read|config\.read)$|\.(read|get|list|search|find|query)$/;
const RISKY = /delete|remove|clear|reset|wipe|erase/i;
const glob = (p: string, cap: string) => p === "*" || p === cap || (p.endsWith("*") && cap.startsWith(p.slice(0, -1)));

/** The audit trail, newest first (last 200, this device only). */
export const auditLog = (): Entry[] => { try { return JSON.parse(ls().getItem(KEY) ?? "[]") ?? []; } catch { return []; } };
/** How many calls each agent made, per minute of the last day: the limits count these, so they don't stop at what the trail still holds. */
type Counts = Record<string, Record<string, number>>;
const COUNT = "utopia:agentcount", MINUTE = 60_000;
const tally = (c: Counts, who: string, at: number) => { const m = (c[Math.floor(at / MINUTE)] ??= {}); m[who] = (m[who] ?? 0) + 1; };
const counts = (): Counts => {
  try { const had = tryParse<Counts | null>(ls().getItem(COUNT), null); if (had) return had; } catch { /* no store: counted again from the trail */ }
  const c: Counts = {};
  auditLog().filter((e) => e.ok).forEach((e) => tally(c, e.who, e.at));
  return c;
};
/** Calls in the last day by the agents `match` names. */
export const usedToday = (match: (who: string) => boolean, now = Date.now()): number =>
  Object.entries(counts()).filter(([m]) => Number(m) * MINUTE > now - DAY).reduce((n, [, by]) => n + Object.entries(by).reduce((k, [who, x]) => (match(who) ? k + x : k), 0), 0);

const mark = (app: string) => { try { return String(hash32(JSON.stringify(library.data(app)))); } catch { return undefined; } }; // no library here (a relay): unknown
const isPoint = (a: Point | undefined, b: Point) => a?.app === b.app && a.at === b.at;
/** Did anything else change the app since the agent's last change from this point? Undo would take that back too, so it asks first. */
export const movedOn = (u: Point) => { const now = auditLog().find((e) => isPoint(e.undo, u))?.undo?.now; return !now || now !== mark(u.app); };

/** One request's undo points by app: many changes take one place in History (it holds few), and Undo on any step goes back to before the request. */
export type Points = Map<string, Point>;
/** The request's undo point for an app: a new one from `keep` once something else changed the app in between. */
export const pointOf = <P extends Point | undefined>(app: string, points: Points, keep: (app: string) => P): P => {
  const had = points.get(app), u = had && !movedOn(had) ? had as P : keep(app);
  if (u) points.set(app, u);
  return u;
};

/** Records one agent step. Returns the entry. A change's undo point joins the line its gate already wrote, so one call is one line and counts once. */
export function audit(e: Omit<Entry, "at">, now = Date.now()): Entry {
  const undo = e.undo && { ...e.undo, now: mark(e.undo.app) }, log = auditLog(), x = { at: now, ...e, ...(undo && { undo }) };
  for (const o of log) if (undo && isPoint(o.undo, undo)) o.undo = undo;
  const gated = e.ok && e.undo ? log.findIndex((o) => o.ok && !o.undo && o.who === e.who && o.cap === e.cap) : -1;
  try {
    if (gated >= 0) log[gated] = { ...log[gated], undo };
    else if (e.ok) {
      const c = counts();
      tally(c, e.who, now);
      ls().setItem(COUNT, JSON.stringify(Object.fromEntries(Object.entries(c).filter(([m]) => Number(m) * MINUTE > now - DAY))));
    }
    ls().setItem(KEY, JSON.stringify((gated >= 0 ? log : [x, ...log]).slice(0, MAX)));
  } catch { /* a full store only loses the trail */ }
  return x;
}

const granted = new Map<string, string[]>();
/** A background agent's grants count as the person's "unattended" list for its own run (set while it runs, null after): reads and what the owner granted; risky steps never. */
export const unattendedFor = (who: string, grants: string[] | null) => void (grants ? granted.set(who, grants.filter((g) => g[0] !== "!")) : granted.delete(who));

/** The refusal once this month's spending reached the person's limit, else null: asked before a cloud model answers, and before an agent's step. */
export const overSpent = (now = Date.now()): string | null => { const max = rules().monthlyCost; return typeof max === "number" && spendOf(now).cost >= max ? "The assistant has reached this month's spending limit. Raise agent.monthlyCost to continue." : null; };

/** A refusal sentence, or null when the agent may run `cap`. `unattended` (a job, nobody watching): only reads and what the person listed; risky steps never. */
export function agentDeny(cap: string, unattended: boolean, now = Date.now(), own?: { who: string; callsPerDay?: number }): string | null {
  const r = rules();
  if (own?.callsPerDay !== undefined && usedToday((who) => who === own.who, now) >= own.callsPerDay) return "This agent has reached its limit for today.";
  const mine = own ? granted.get(own.who) ?? [] : [];
  if (unattended && !(READS.test(cap) || (r.unattended ?? []).some((p) => glob(p, cap)) || mine.some((p) => glob(p, cap))) || (unattended && RISKY.test(cap)))
    return `${cap} needs your OK: it can't run unattended. Allow it in Settings → agent → unattended, or run it yourself.`;
  if (usedToday(() => true, now) >= (r.callsPerDay ?? 500)) return "The assistant has reached today's limit. Raise agent.callsPerDay to continue.";
  return overSpent(now);
}

/** Gate + record in one: null when allowed (recorded as run), else the refusal (recorded as refused). */
export function agentGate(cap: string, who: string, unattended: boolean, now = Date.now(), own?: { callsPerDay?: number }): string | null {
  const why = agentDeny(cap, unattended, now, { who, ...own });
  audit({ who, cap, ok: !why, ...(why && { why }) }, now);
  return why;
}

/** Goes back to the newest `n` undo points of agents, newest first (one request has one for each app it changed); returns how many. `restore` is library.restore. */
export function undoLast(restore: (app: string, at: number) => unknown, n = 1): number {
  const log = auditLog(), todo = log.flatMap((e) => e.undo ?? []).filter((u, i, all) => all.findIndex((o) => isPoint(o, u)) === i).slice(0, n);
  todo.forEach((u) => restore(u.app, u.at));
  try { ls().setItem(KEY, JSON.stringify(log.map((e) => (todo.some((u) => isPoint(e.undo, u)) ? { ...e, undo: undefined } : e)))); } catch { /* ignore */ }
  return todo.length;
}
