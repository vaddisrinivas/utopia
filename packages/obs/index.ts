// Per-app observability, off by default (ADR 0067): an app's person turns on logs, crashes or traces for ONE app; nothing is kept for an app
// that isn't opted in. Everything stays on this device. `report` is the one-tap share: only what the stripped log lines contain (clean():
// no values, no URLs), app id, build and the device's own scrubbed crash lines (scrub()), never data.
import { build, clean, events, log } from "@utopia/net/log";
import { crashes, scrub } from "@utopia/device/crash";

export type Signal = "logs" | "crashes" | "traces";
export type Trace = { at: number; app: string; name: string; ms: number };
const KEY = "utopia:obs", TRACES = "utopia:obs:traces", MAX = 200;
const ls = () => globalThis.localStorage;
const read = <T>(k: string, d: T): T => { try { return JSON.parse(ls().getItem(k) ?? "") ?? d; } catch { return d; } };

/** The signals turned on for an app (none by default). */
export const enabled = (app: string): Signal[] => (read<Record<string, Signal[]>>(KEY, {})[app] ?? []);
export function setEnabled(app: string, signal: Signal, on: boolean) {
  const all = read<Record<string, Signal[]>>(KEY, {}), next = new Set(all[app] ?? []);
  on ? next.add(signal) : next.delete(signal);
  if (next.size) all[app] = [...next]; else delete all[app]; // off for everything forgets the app's traces too
  ls().setItem(KEY, JSON.stringify(all));
  if (!next.has("traces")) ls().setItem(TRACES, JSON.stringify(read<Trace[]>(TRACES, []).filter((t) => t.app !== app)));
}

/** Keep a failure line for the app, only if it opted into logs; the text is cleaned of values. Returns whether it was kept. */
export const note = (app: string, msg: string) => enabled(app).includes("logs") && (log(app, "action", msg), true);
/** Keep how long a named step took, only if the app opted into traces; the last 200 across apps. */
export function trace(app: string, name: string, ms: number, at = Date.now()) {
  if (!enabled(app).includes("traces")) return false;
  ls().setItem(TRACES, JSON.stringify([{ at, app, name: clean(name), ms: Math.round(ms) }, ...read<Trace[]>(TRACES, [])].slice(0, MAX)));
  return true;
}
export const traces = (app: string) => read<Trace[]>(TRACES, []).filter((t) => t.app === app);

/** The one-tap report for an app: plain text of what is kept for it (only the signals on), already stripped. Empty signals give a short "nothing kept". */
export function report(app: string, now = Date.now()) {
  const on = enabled(app), out = [`Utopia report: ${app} · build ${build()} · ${new Date(now).toISOString()}`];
  if (on.includes("logs")) out.push("Logs", ...events().filter((e) => e.app === app).map((e) => `  ${new Date(e.at).toISOString()} ${e.kind} ${clean(e.msg)}`));
  if (on.includes("crashes")) out.push("Crashes", ...crashes().filter((c) => c.stack.some((l) => l.includes(app)) || c.msg.includes(app)).map((c) => `  ${c.count}× ${scrub(c.name)}: ${scrub(c.msg)}`));
  if (on.includes("traces")) out.push("Traces", ...traces(app).map((t) => `  ${t.name} ${t.ms} ms`));
  return on.length ? out.join("\n") : `${out[0]}\nNothing is kept for this app. Turn on logs, crashes or traces for it first.`;
}
