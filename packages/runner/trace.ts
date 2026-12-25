// What a workflow run did, step by step, and why it took the branch it took (docs/guide/workflows.md): kept on the run in Your data.
import type { JsonObject } from "@utopia/a2ui";
import { unsent } from "@utopia/net/fetch";

/** One step of a run: done, failed (with the reason) or skipped (never reached). */
export type StepRec = { n: number; label: string; status: "done" | "failed" | "skipped"; text?: string };
/** One condition the run evaluated: what it asked, the values it looked at (`unknown`: ones it could not find), and which way it went. */
export type IfRec = { cond: string; values: Record<string, unknown>; unknown: string[]; held: boolean };
/** `top`: how many of the rule's own steps (not those inside a branch or repeat) were reached. */
export type Trace = { steps: StepRec[]; ifs: IfRec[]; top: number };
export const newTrace = (): Trace => ({ steps: [], ifs: [], top: 0 });

const at = (o: unknown, path: string) => path.split(".").reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<string, unknown>)[k] : undefined), o);
/** The `{"var": "item.done"}` names a JsonLogic condition reads, and "@path" pointers of an app expression. */
function names(c: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(c)) c.forEach((x) => names(x, out));
  else if (c && typeof c === "object") for (const [k, v] of Object.entries(c)) {
    if (k === "var") typeof v === "string" ? out.add(v) : Array.isArray(v) && typeof v[0] === "string" && out.add(v[0]);
    else if (k === "@path" && typeof v === "string") out.add(v.replace(/^\//, "").replace(/\//g, "."));
    else names(v, out);
  }
  return out;
}
const short = (v: unknown) => { const s = JSON.stringify(v) ?? "undefined"; return s.length > 80 ? `${s.slice(0, 77)}…` : s; };
/** The condition as asked, the values it looked at in `facts`, and the answer. */
export function explain(cond: unknown, facts: unknown, held: boolean): IfRec {
  const values: Record<string, unknown> = {}, unknown: string[] = [];
  for (const n of names(cond)) { const v = at(facts, n); if (v === undefined || v === null) unknown.push(n); else values[n] = v; }
  return { cond: short(cond), values, unknown, held };
}
/** A step in a few words, for the record. */
export const labelOf = (s: Record<string, unknown>): string =>
  s.delay ? `wait ${String(s.delay)}` : s.run ? `run ${String(s.run)}` : s.command ? `command ${String(s.command)}` : s.then ? `then ${String(s.then)}` : s.set ? "change the item" : s.if !== undefined ? "branch" : s.parallel ? "in parallel" : s.repeat ? "repeat" : s.variables ? "set variables" : s.stop !== undefined ? "stop" : "step";

/** Marks the rule's own steps after the last one reached as skipped (a run that stopped or failed early). */
export function finish(t: Trace, total: number): Trace {
  for (let n = t.top + 1; n <= total; n++) t.steps.push({ n: t.steps.length + 1, label: "", status: "skipped" });
  return t;
}

/** One line a person reads: "✓ then tasks/list · ✗ run notes/send: no network · 2 not reached; asked item.done = true (held)". */
export function summary(t: Trace | undefined): string {
  if (!t) return "";
  const marks = { done: "✓", failed: "✗", skipped: "–" } as const, done = t.steps.filter((s) => s.status !== "skipped"), skipped = t.steps.length - done.length;
  const steps = done.map((s) => `${marks[s.status]} ${s.label}${s.text && s.status === "failed" ? `: ${s.text}` : ""}`).join(" · "), n = skipped ? ` · ${skipped} not reached` : "";
  const ifs = t.ifs.map((i) => `${Object.entries(i.values).map(([k, v]) => `${k} = ${short(v)}`).join(", ") || i.cond}${i.unknown.length ? ` (unknown: ${i.unknown.join(", ")})` : ""} → ${i.held ? "yes" : "no"}`).join("; ");
  return [steps + n, ifs && `asked ${ifs}`].filter(Boolean).join("; ");
}

// --- the same event twice, and a network that blinks ---
const KEYS = "utopia:flowKeys", WINDOW = 5000, KEEP = 200;
/** True the first time a rule fires for this exact item within a few seconds: a second tab, a replayed webhook or a double check does not run it twice. */
export function firstRun(flow: string, item: JsonObject, before?: JsonObject, now = Date.now()): boolean {
  const key = `${flow}|${JSON.stringify(item)}|${before ? JSON.stringify(before) : ""}`;
  let seen: [string, number][] = [];
  try { seen = JSON.parse(globalThis.localStorage.getItem(KEYS) ?? "[]"); } catch { /* start again */ }
  seen = seen.filter(([, t]) => now - t < WINDOW);
  if (seen.some(([k]) => k === key)) return false;
  try { globalThis.localStorage.setItem(KEYS, JSON.stringify([...seen, [key, now]].slice(-KEEP))); } catch { /* a full store only costs the check */ }
  return true;
}
/** A failure worth trying again from here: the request certainly never left. Anything else may have been acted on; a connector's own `retry` handles what is safe to repeat. */
export const transient = unsent;
/** Runs `go`, trying again after each wait while the failure is transient (1 s, then 4 s): bounded, so a dead network ends in the inbox, not a loop. */
export async function retry<T>(go: () => Promise<T>, waits: number[] = [1000, 4000]): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await go(); } catch (e) { if (i >= waits.length || !transient(e)) throw e; await new Promise((r) => setTimeout(r, waits[i])); }
  }
}
