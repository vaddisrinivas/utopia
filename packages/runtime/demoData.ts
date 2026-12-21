// ADR 0077 §5: seed rows are demo data. Tagged `$demo: true`, loaded only when a demo is kept or the person asks for sample data; "start fresh" deletes only tagged rows.
import type { JsonObject } from "@utopia/a2ui";
import { initialData, surfaces, type UtopiaPackage } from "./package";

/** Root marker: this app's data has been through the demo tagging (a fresh start, or an existing install's seed rows tagged once). */
export const TAGGED = "$demoTagged";
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isRows = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.length > 0 && v.every((r) => isObj(r) && typeof r.id === "string");
export const isDemo = (r: unknown) => isObj(r) && r.$demo === true;

/** The app's seed: each top-level list it names in `sample` that its starting data has rows in. Any other list is real content and installs with its rows. */
export const seedLists = (pkg: UtopiaPackage): Record<string, Record<string, unknown>[]> =>
  Object.fromEntries(Object.entries(initialData(pkg)).filter(([k, v]) => !k.startsWith("$") && (pkg.utopia.sample ?? []).includes(k) && isRows(v)) as [string, Record<string, unknown>[]][]);
export const hasSeed = (pkg: UtopiaPackage) => Object.keys(seedLists(pkg)).length > 0;
const tag = (r: Record<string, unknown>) => ({ ...r, $demo: true });

/** What a fresh install starts with: the seed rows, tagged demo, so the app opens non-empty; "start fresh" deletes only those. */
export function startData(pkg: UtopiaPackage): JsonObject {
  const d = { ...initialData(pkg), [TAGGED]: true } as JsonObject;
  for (const [k, seed] of Object.entries(seedLists(pkg))) d[k] = seed.map(tag) as never;
  return d;
}

/** Saved data before the app opens: none → the tagged seed; data from before tagging → its untouched seed rows tagged (an edited row, or one the person added, never is). */
export function prepare(pkg: UtopiaPackage, saved: JsonObject | undefined): JsonObject | undefined {
  if (!hasSeed(pkg) || saved?.[TAGGED]) return saved;
  if (!saved || !Object.keys(saved).some((k) => !k.startsWith("$"))) return startData(pkg); // never saved (or saved nothing but bookkeeping)
  const out: JsonObject = { ...saved, [TAGGED]: true };
  for (const [k, seed] of Object.entries(seedLists(pkg))) {
    const rows = saved[k];
    if (rows === undefined) { out[k] = seed.map(tag) as never; continue; } // it was filled from the seed when the app opened
    if (!Array.isArray(rows)) continue;
    out[k] = rows.map((r) => {
      const s = isObj(r) ? seed.find((x) => x.id === r.id) : undefined;
      return s && isObj(r) && Object.keys(r).every((f) => f === "at" || f in s) && Object.keys(s).every((f) => f === "at" || JSON.stringify(s[f]) === JSON.stringify(r[f])) ? tag(r) : r;
    }) as never;
  }
  return out;
}

/** The sample data added: each seed row not there yet, tagged. Rows the person has are kept as they are. */
export function withSample(pkg: UtopiaPackage, data: JsonObject | undefined): JsonObject {
  const d: JsonObject = { ...(data ?? startData(pkg)), [TAGGED]: true };
  for (const [k, seed] of Object.entries(seedLists(pkg))) {
    const have = Array.isArray(d[k]) ? (d[k] as Record<string, unknown>[]) : [];
    d[k] = [...have, ...seed.filter((s) => !have.some((r) => isObj(r) && r.id === s.id)).map(tag)] as never;
  }
  return d;
}

/** The data with every demo row taken out (top-level lists). */
export function withoutDemo(data: JsonObject): JsonObject {
  const d: JsonObject = { ...data };
  for (const [k, v] of Object.entries(d)) if (Array.isArray(v) && v.some(isDemo)) d[k] = v.filter((r) => !isDemo(r)) as never;
  return d;
}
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
