// Pure helpers of the click-everything crawler (test/e2e/crawl.spec.ts, scripts/crawl-bundle.mts): state hash, tree and data diffs, sample values, flags.
import { createHash } from "node:crypto";

export type Change = { path: string; before?: unknown; after?: unknown };
export type Flag = "error" | "crash" | "dead" | "unlabeled" | "axe" | "overflow" | "clipped" | "shift" | "egress" | "a11y";
export const FLAGS: Flag[] = ["error", "crash", "dead", "unlabeled", "axe", "overflow", "clipped", "shift", "egress", "a11y"];

/** An a11y snapshot (Playwright's ariaSnapshot YAML) cut to its shape: roles and names, with digits collapsed so a clock or counter isn't a new screen. */
export const treeShape = (tree: string) =>
  tree.split("\n").map((l) => l.replace(/\d+/g, "#").replace(/\s+\[[^\]]*\]/g, "").replace(/:\s.*$/, "").trimEnd()).filter(Boolean).join("\n");

/** What makes one screen state: the route, the shape of its a11y tree and the app's data (`dataKeys`: which data changed shape, not each value, so typing doesn't make a new screen). */
export const stateHash = (route: string, tree: string, data: unknown) =>
  createHash("sha1").update(`${route}\n${treeShape(tree)}\n${JSON.stringify(dataShape(data))}`).digest("hex").slice(0, 12);

/** Data cut to its structure: keys and value types, lists to their length class (0, 1, many). */
export function dataShape(v: unknown): unknown {
  if (Array.isArray(v)) return [v.length > 1 ? "many" : v.length, v.length ? dataShape(v[0]) : null];
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, dataShape(x)]));
  return v === null ? "null" : typeof v;
}

/** Lines added to and removed from an a11y snapshot (as multisets, so a moved line is not a change). */
export function treeDiff(before: string, after: string) {
  const count = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean).reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map<string, number>());
  const a = count(before), b = count(after), added: string[] = [], removed: string[] = [];
  for (const [l, n] of b) for (let i = a.get(l) ?? 0; i < n; i++) added.push(l);
  for (const [l, n] of a) for (let i = b.get(l) ?? 0; i < n; i++) removed.push(l);
  return { added, removed };
}

/** Every leaf path that differs between two JSON values (`/a/0/b`), capped. */
export function jsonDiff(a: unknown, b: unknown, path = "", out: Change[] = [], cap = 200): Change[] {
  if (out.length >= cap || JSON.stringify(a) === JSON.stringify(b)) return out;
  const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";
  if (obj(a) && obj(b) && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) jsonDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}/${k}`, out, cap);
    return out;
  }
  out.push({ path: path || "/", before: a, after: b });
  return out;
}

/** A sample value for a field, by its type, then its name (a typed value, never random: two runs type the same). */
export function sampleValue(type: string, name: string): string {
  const t = type.toLowerCase(), n = name.toLowerCase();
  if (t === "email" || /e-?mail/.test(n)) return "sam@example.com";
  if (t === "tel" || /phone|mobile/.test(n)) return "5551234567";
  if (t === "url" || /\burl\b|link|website/.test(n)) return "https://example.com";
  if (t === "date" || /\bdate\b/.test(n)) return "2026-03-08";
  if (t === "time") return "09:30";
  if (t === "number" || /amount|price|cost|qty|quantity|count|how many|\bage\b|weight|miles|km/.test(n)) return "42";
  if (/name/.test(n)) return "Sam Sample";
  if (/search|find|filter/.test(n)) return "sample";
  return "Sample text";
}

export type Control = { role: string; name: string; type?: string; tag?: string; external?: boolean; disabled?: boolean };
/** A stable key for a control within a screen: role, name, and which one of its twins. */
export const controlKey = (c: Control, nth: number) => `${c.role}|${c.name}|${nth}`;
/** Only a link that leaves the app is skipped (the crawl stays in the app); anything else is acted on once per state. */
export const skipControl = (c: Control) => !!c.disabled || !!c.external;

/** Flags for one step: what is wrong with it, in plain words. */
export function flagsFor(s: { kind: string; errors: string[]; egress: string[]; crashed: boolean; ui: { added: string[]; removed: string[] }; data: Change[]; urlChanged: boolean; failed?: string; unlabeled: boolean; axe: string[]; overflow: string[]; clipped: string[]; shift: number; a11y?: string[] }): { flag: Flag; note: string }[] {
  const f: { flag: Flag; note: string }[] = [];
  if (s.crashed) f.push({ flag: "crash", note: "page closed or showed an error screen" });
  if (s.errors.length) f.push({ flag: "error", note: s.errors.slice(0, 3).join(" | ") });
  if (s.failed) f.push({ flag: "dead", note: `not actionable: ${s.failed}` });
  else if (s.kind === "click" && !s.ui.added.length && !s.ui.removed.length && !s.data.length && !s.urlChanged) f.push({ flag: "dead", note: "no UI, data or route change" });
  if (s.unlabeled) f.push({ flag: "unlabeled", note: "control has no accessible name" });
  if (s.axe.length) f.push({ flag: "axe", note: s.axe.join(", ") });
  if (s.overflow.length) f.push({ flag: "overflow", note: s.overflow.join(" ") });
  if (s.clipped.length) f.push({ flag: "clipped", note: s.clipped.join(" | ") });
  if (s.shift > 0.1) f.push({ flag: "shift", note: `layout shift ${s.shift.toFixed(2)}` });
  if (s.a11y?.length) f.push({ flag: "a11y", note: s.a11y.slice(0, 6).join(" | ") });
  if (s.egress.length) f.push({ flag: "egress", note: s.egress.join(" ") });
  return f;
}

/** A run id: a name, or the time the run began. */
export const runId = (d = new Date()) => d.toISOString().replace(/[-:]/g, "").slice(0, 13).replace("T", "-");
