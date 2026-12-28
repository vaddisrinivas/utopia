// ADR 0077 §5: seed rows are examples, not the person's data. An app starts without them; asking (Show me an example, or keeping a demo's rows) adds them tagged `$demo: true`. Clear removes only tagged rows still as shipped.
import type { JsonObject } from "@utopia/a2ui";
import { initialData, surfaces, type UtopiaPackage } from "./package";
import { canon } from "@utopia/util/json";
import { isObj } from "@utopia/util/obj";
/** Root marker: this app's data has been through the demo tagging (a fresh start, or an existing install's seed rows tagged once). */
export const TAGGED = "$demoTagged";
const isRows = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.length > 0 && v.every((r) => isObj(r) && typeof r.id === "string");
export const isDemo = (r: unknown) => isObj(r) && r.$demo === true;
/** The app's seed: each top-level list it names in `sample` that its starting data has rows in. Any other list is real content and installs with its rows. */
export const seedLists = (pkg: UtopiaPackage): Record<string, Record<string, unknown>[]> =>
  Object.fromEntries(Object.entries(initialData(pkg)).filter(([k, v]) => !k.startsWith("$") && (pkg.utopia.sample ?? []).includes(k) && isRows(v)) as [string, Record<string, unknown>[]][]);
export const hasSeed = (pkg: UtopiaPackage) => Object.keys(seedLists(pkg)).length > 0;
const tag = (r: Record<string, unknown>) => ({ ...r, $demo: true });
/** A row after a change (in the app, by an action, by the assistant): an example you changed in any way is yours, and Clear keeps it. */
export function owned<T extends object>(row: T, was: object): T {
  const { $demo: _, ...mine } = row as Record<string, unknown>;
  return !isDemo(row) || Object.keys(row).every((f) => f === "at" || JSON.stringify((row as Record<string, unknown>)[f]) === JSON.stringify((was as Record<string, unknown>)[f])) ? row : (mine as T);
}
/** Still exactly the seed row (the tag and the time apart). */
const isSeedRow = (r: unknown, seed: readonly Record<string, unknown>[]) => isObj(r) && seed.some((s) => s.id === r.id && Object.keys(r).every((f) => f === "at" || f === "$demo" || f in s) && Object.keys(s).every((f) => f === "at" || JSON.stringify(s[f]) === JSON.stringify(r[f])));
/** The examples that can be told apart safely (tagged and still as shipped): Clear removes only those; a tagged row that differs is kept and is yours. */
export const removable = (pkg: UtopiaPackage, data: JsonObject | undefined): number =>
  Object.entries(seedLists(pkg)).reduce((n, [k, seed]) => n + (Array.isArray(data?.[k]) ? (data[k] as unknown[]).filter((r) => isDemo(r) && isSeedRow(r, seed)).length : 0), 0);
export const clear = (pkg: UtopiaPackage, data: JsonObject, seeds = seedLists(pkg)): JsonObject =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) && seeds[k] ? (v as unknown[]).flatMap((r) => (!isDemo(r) ? [r] : isSeedRow(r, seeds[k]) ? [] : [owned(r as object, {})])) : v])) as JsonObject;
/** What a fresh install starts with: the lists examples come in, empty. They are added only when asked for (`withSample`). */
export function startData(pkg: UtopiaPackage): JsonObject {
  return { ...initialData(pkg), [TAGGED]: true, ...Object.fromEntries(Object.keys(seedLists(pkg)).map((k) => [k, []])) } as JsonObject;
}
/** Saved data before the app opens: none → `startData`; data from before tagging → its untouched seed rows tagged (an edited row, or one the person added, never is). */
export function prepare(pkg: UtopiaPackage, saved: JsonObject | undefined): JsonObject | undefined {
  const was = Object.entries(saved ?? {}).filter(([k, v]) => !pkg.utopia.sample?.includes(k) && Array.isArray(v) && v.some(isDemo)); // examples once, the app's own content since: no longer marked, so counted like any row
  if (was.length) return prepare(pkg, { ...saved, ...Object.fromEntries(was.map(([k, v]) => [k, (v as object[]).map((r) => owned(r, {}))])) } as JsonObject);
  if (!hasSeed(pkg) || saved?.[TAGGED] || saved?.$locked) return saved; // sealed: neither fresh nor empty, it says it is locked
  if (!saved || !Object.keys(saved).some((k) => !k.startsWith("$"))) return startData(pkg); // never saved (or saved nothing but bookkeeping)
  const out: JsonObject = { ...saved, [TAGGED]: true };
  for (const [k, seed] of Object.entries(seedLists(pkg))) {
    const rows = saved[k]; // none: it was filled from the seed when the app opened
    out[k] = (rows === undefined ? seed.map(tag) : Array.isArray(rows) ? rows.map((r) => (isSeedRow(r, seed) ? tag(r as never) : r)) : rows) as never;
  }
  return out;
}
/** The lists the app came with (not examples), while nothing at all was entered in the app: nobody's edit. A first sync puts them behind what the person's other devices have (device.ts). After any entry they are part of it: a task names the list it is in. */
export const untouched = (pkg: UtopiaPackage, data: JsonObject | undefined): JsonObject => {
  const start = startData(pkg), entered = Object.keys({ ...start, ...data }).some((k) => !k.startsWith("$") && !["view", "ui", "draft", "stats"].includes(k) && canon(data?.[k]) !== canon(start[k])); // the screen's own state is no entry
  return entered ? {} : Object.fromEntries(Object.entries(start).filter(([k, v]) => Array.isArray(v) && v.length > 0 && !(pkg.utopia.sample ?? []).includes(k))) as JsonObject;
};
/** The data as anything outside the app's own screen may count it: without the examples. */
export const real = (pkg: UtopiaPackage, saved: JsonObject | undefined): JsonObject => withoutDemo(prepare(pkg, saved) ?? {});
/** The sample data added: each seed row not there yet, tagged. Rows the person has are kept as they are. */
export function withSample(pkg: UtopiaPackage, data: JsonObject | undefined): JsonObject {
  const d: JsonObject = { ...(prepare(pkg, data) ?? startData(pkg)), [TAGGED]: true };
  for (const [k, seed] of Object.entries(seedLists(pkg))) {
    const have = Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]) : [];
    d[k] = [...have, ...seed.filter((s) => !have.some((r) => isObj(r) && r.id === s.id)).map(tag)] as never;
  }
  return d;
}

/** The data with every demo row taken out (top-level lists). */
export const withoutDemo = <T extends JsonObject | undefined>(data: T): T =>
  (data && Object.fromEntries(Object.entries(data).map(([k, v]) => [k, Array.isArray(v) && v.some(isDemo) ? v.filter((r) => !isDemo(r)) : v]))) as T;
export const demoCount = (data: JsonObject | undefined) => Object.values(data ?? {}).reduce<number>((n, v) => n + (Array.isArray(v) ? v.filter(isDemo).length : 0), 0);
/** After a run on `withoutDemo(before)`: its result with the demo rows put back where they were (appended to their list). */
export function restoreDemo(after: JsonObject, before: JsonObject | undefined): JsonObject {
  if (!before || !demoCount(before)) return after;
  const d: JsonObject = { ...after };
  for (const [k, v] of Object.entries(before)) if (Array.isArray(v) && v.some(isDemo)) d[k] = [...v.filter(isDemo), ...(Array.isArray(d[k]) ? d[k] as unknown[] : [])] as never;
  return d;
}
/** Whether the app shows nothing of its own yet: no rows in any seed list, real or demo. */
export const isEmpty = (pkg: UtopiaPackage, data: JsonObject | undefined) => hasSeed(pkg) && Object.keys(seedLists(pkg)).every((k) => !Array.isArray(data?.[k]) || !(data[k] as unknown[]).length);

type Track = { version: 1; title?: string; steps: Record<string, unknown>[] };
const labels = (pkg: UtopiaPackage) => { // the first screen's button labels, in order
  const first = pkg.messages.find((m) => "createSurface" in m) as { createSurface: { components?: { id: string; component: string; child?: string; text?: unknown }[] } } | undefined;
  const cs = first?.createSurface.components ?? [];
  return cs.flatMap((c) => { const t = c.component === "Button" ? cs.find((x) => x.id === c.child)?.text : undefined; return typeof t === "string" && t.trim() ? [t] : []; });
};
/** A track made from the app itself when it ships none: open each screen, add a sample row, press its main buttons. */
export function autoTrack(pkg: UtopiaPackage): Track {
  const ids = surfaces(pkg), steps: Record<string, unknown>[] = [{ do: "caption", text: pkg.name }];
  for (const s of ids) steps.push({ do: "open", screen: s }, { do: "wait", ms: 900 });
  steps.push({ do: "open", screen: ids[0] });
  for (const [k, rows] of Object.entries(seedLists(pkg))) steps.push({ do: "set", path: `/${k}`, value: [...rows, { ...rows[0], id: "demo-new" }] }, { do: "wait", ms: 700 });
  for (const label of labels(pkg).slice(0, 3)) steps.push({ do: "tap", target: { label } }, { do: "wait", ms: 700 }, { do: "open", screen: ids[0] });
  return { version: 1, title: pkg.name, steps };
}
