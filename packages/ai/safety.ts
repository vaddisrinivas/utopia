// Safety rules for AI agents (ADR 0065): what runs unattended, usage limits, an audit trail, and undo. One gate, called by execute() for `ai` and `job`
// callers and by the assistant's tool loop. Limits live in the config doc under `agent` (config.write "agent.callsPerDay" etc.); nothing leaves the device.
import { readConfig } from "../runtime/appsettingsConfig";
import { spendOf } from "./spend";

/** `agent` in the config doc: callsPerDay (default 500), monthlyCost in $ (none), unattended (capability globs a job may run; reads always may). */
type Rules = { callsPerDay?: number; monthlyCost?: number; unattended?: string[] };
export type Entry = { at: number; who: string; cap: string; ok: boolean; why?: string; undo?: { app: string; at: number } };
const KEY = "utopia:agentlog", MAX = 200, DAY = 86_400_000, ls = () => globalThis.localStorage;
const rules = (): Rules => (readConfig("agent") as Rules | undefined) ?? {};
const READS = /^(data\.(read|query|aggregate)|file\.read|config\.read)$|\.(read|get|list|search|find|query)$/;
const RISKY = /delete|remove|clear|reset|wipe|erase/i;
const glob = (p: string, cap: string) => p === "*" || p === cap || (p.endsWith("*") && cap.startsWith(p.slice(0, -1)));

/** The audit trail, newest first (last 200, this device only). */
export const auditLog = (): Entry[] => { try { return JSON.parse(ls().getItem(KEY) ?? "[]") ?? []; } catch { return []; } };
/** Records one agent step. Returns the entry. */
export function audit(e: Omit<Entry, "at">, now = Date.now()): Entry {
  const x = { at: now, ...e };
  try { ls().setItem(KEY, JSON.stringify([x, ...auditLog()].slice(0, MAX))); } catch { /* a full store only loses the trail */ }
  return x;
}

const granted = new Map<string, string[]>();
/** A background agent's grants count as the person's "unattended" list for its own run (set while it runs, null after): reads and what the owner granted; risky steps never. */
export const unattendedFor = (who: string, grants: string[] | null) => void (grants ? granted.set(who, grants.filter((g) => g[0] !== "!")) : granted.delete(who));

/** A refusal sentence, or null when the agent may run `cap`. `unattended` (a job, nobody watching): only reads and what the person listed; risky steps never. */
export function agentDeny(cap: string, unattended: boolean, now = Date.now(), own?: { who: string; callsPerDay?: number }): string | null {
  const r = rules();
  if (own?.callsPerDay !== undefined && auditLog().filter((e) => e.who === own.who && now - e.at < DAY && e.ok).length >= own.callsPerDay) return "This agent has reached its limit for today.";
  const mine = own ? granted.get(own.who) ?? [] : [];
  if (unattended && !(READS.test(cap) || (r.unattended ?? []).some((p) => glob(p, cap)) || mine.some((p) => glob(p, cap))) || (unattended && RISKY.test(cap)))
    return `${cap} needs your OK: it can't run unattended. Allow it in Settings → agent → unattended, or run it yourself.`;
  if (auditLog().filter((e) => now - e.at < DAY && e.ok).length >= (r.callsPerDay ?? 500)) return "The assistant has reached today's limit. Raise agent.callsPerDay to continue.";
  if (r.monthlyCost !== undefined && spendOf(now).cost >= r.monthlyCost) return "The assistant has reached this month's spending limit. Raise agent.monthlyCost to continue.";
  return null;
}

/** Gate + record in one: null when allowed (recorded as run), else the refusal (recorded as refused). */
export function agentGate(cap: string, who: string, unattended: boolean, now = Date.now(), own?: { callsPerDay?: number }): string | null {
  const why = agentDeny(cap, unattended, now, { who, ...own });
  audit({ who, cap, ok: !why, ...(why && { why }) }, now);
  return why;
}

/** Takes back the newest `n` agent changes that kept a version (the assistant's `before`), newest first; returns how many. `restore` is library.restore. */
export function undoLast(restore: (app: string, at: number) => unknown, n = 1): number {
  const log = auditLog(), todo = log.filter((e) => e.undo).slice(0, n);
  todo.forEach((e) => restore(e.undo!.app, e.undo!.at));
  try { ls().setItem(KEY, JSON.stringify(log.map((e) => (todo.includes(e) ? { ...e, undo: undefined } : e)))); } catch { /* ignore */ }
  return todo.length;
}
