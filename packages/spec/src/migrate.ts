// Versioned app data (ADR 0066, 0065): each app's saved data carries `$version`; when the app's shape changes, the declared migration steps run
// on load and on sync receive. Pure JSON in, pure JSON out; no imports from src/. Never loses data: the old copy stays under BACKUP until
// the next successful sync (confirmSynced), a failed migration returns the data untouched with a plain-words reason, and every step is idempotent.
import type { Doc, Migration } from "../../../spec/v3/storage";

type J = Record<string, unknown>;
export const VERSION_KEY = "$version";
export const BACKUP_KEY = "$backup";
const isObj = (v: unknown): v is J => !!v && typeof v === "object" && !Array.isArray(v);
const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** A declarative step. Paths are JSON Pointers into the data; `*` stands for every item of a list (or every value of an object). */
export type Step =
  | { do: "rename"; from: string; to: string }                                 // the value at `from` now lives at `to` (a field rename, or a move between objects)
  | { do: "move"; from: string; to: string }                                   // alias of rename: reads better when the parent changes
  | { do: "default"; path: string; value: unknown }                            // fill `path` when nothing is there
  | { do: "split"; from: string; to: [string, string, ...string[]]; by?: string } // "Ada Lovelace" -> first, last; the last target takes the rest
  | { do: "fn"; name: string; args?: unknown };                                // escape hatch: a function the runtime registered by name
/** A migration made of declarative steps (`{do: ...}`) rather than ops. */
export const isStepList = (v: unknown): v is Step[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && typeof x.do === "string");
export type Steps = Record<string, Step[]>;                                    // "2": the steps that bring version 1's data to version 2
export type MigrationFn = (data: J, args: unknown) => J;

const FNS = new Map<string, MigrationFn>();
/** The runtime registers its named functions here. A function must be pure and idempotent, and must not drop values (it receives a copy). */
export const registerMigrationFn = (name: string, fn: MigrationFn) => void FNS.set(name, fn);
export const migrationFns = () => [...FNS.keys()];

const parse = (p: string): string[] => {
  if (typeof p !== "string" || (p !== "" && !p.startsWith("/"))) throw new Error(`"${p}" is not a path`);
  return p === "" ? [] : p.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
};
/** Every concrete path a pattern with `*` names in `root`. */
const expand = (root: unknown, parts: string[], at: string[] = []): string[][] => {
  if (!parts.length) return [at];
  const [h, ...rest] = parts;
  if (h === "*") return Array.isArray(root) ? root.flatMap((v, i) => expand(v, rest, [...at, String(i)])) : isObj(root) ? Object.keys(root).flatMap((k) => expand(root[k], rest, [...at, k])) : [];
  return isObj(root) || Array.isArray(root) ? expand((root as J)[h], rest, [...at, h]) : rest.length ? [] : [[...at, h]];
};
const has = (root: unknown, p: string[]): boolean => p.reduce<unknown>((o, k) => (isObj(o) || Array.isArray(o) ? (Object.hasOwn(o, k) ? (o as J)[k] : MISSING) : MISSING), root) !== MISSING;
const MISSING = Symbol("missing");
const get = (root: unknown, p: string[]): unknown => p.reduce<unknown>((o, k) => (isObj(o) || Array.isArray(o) ? (o as J)[k] : undefined), root);
const set = (root: J, p: string[], v: unknown) => {
  let o: any = root;
  p.slice(0, -1).forEach((k, i) => { if (!isObj(o[k]) && !Array.isArray(o[k])) o[k] = /^\d+$/.test(p[i + 1]) ? [] : {}; o = o[k]; });
  o[p[p.length - 1]] = v;
};
const del = (root: J, p: string[]) => { const o: any = get(root, p.slice(0, -1)); if (Array.isArray(o)) o.splice(+p[p.length - 1], 1); else if (isObj(o)) delete o[p[p.length - 1]]; };
/** The target path for a source match: `*` in `to` takes what the same `*` matched in `from`. */
const target = (from: string[], match: string[], to: string[]): string[] => { let n = 0; const stars = from.flatMap((k, i) => (k === "*" ? [match[i]] : [])); return to.map((k) => (k === "*" ? stars[n++] ?? k : k)); };

/** One step on a copy of the data; the same step run again on its own output changes nothing. */
export function applyStep(data: J, s: Step): J {
  const d = clone(data);
  if (s.do === "fn") {
    const f = FNS.get(s.name);
    if (!f) throw new Error(`the step "${s.name}" isn't available in this version of Utopia`);
    return f(d, s.args);
  }
  if (s.do === "default") { for (const p of expand(d, parse(s.path))) if (!has(d, p) || get(d, p) === undefined) set(d, p, clone(s.value)); return d; }
  const from = parse(s.from), to = s.do === "split" ? [] : parse(s.to);
  // list items go from the last to the first so removing one never shifts a path still to be read
  for (const m of expand(d, from).reverse()) {
    if (!has(d, m)) continue; // already moved: nothing to do
    const v = get(d, m), t = target(from, m, to);
    if (s.do === "split") {
      if (typeof v !== "string") continue;
      const targets = s.to.map((x) => target(from, m, parse(x))), by = s.by ?? " ", at = v.split(by), parts = [...at.slice(0, targets.length - 1), at.slice(targets.length - 1).join(by)];
      targets.forEach((tp, i) => { if (!has(d, tp)) set(d, tp, parts[i] ?? ""); }); // a target already filled is kept, never overwritten
      if (!targets.some((tp) => tp.join("/") === m.join("/"))) del(d, m);
      continue;
    }
    if (m.join("/") === t.join("/")) continue;
    if (has(d, t)) continue; // both exist: keep the new one, leave the old where it is (the backup has it too)
    set(d, t, v);
    del(d, m);
  }
  return d;
}

export type Spec = { version: number; steps?: Steps };
export type Outcome = { ok: boolean; data: J; from: number; to: number; changed: boolean; newer?: boolean; text?: string };

export const versionOf = (d: unknown): number => (isObj(d) && Number.isInteger(d[VERSION_KEY]) && (d[VERSION_KEY] as number) > 0 ? (d[VERSION_KEY] as number) : 0);

/**
 * Bring saved (or received) data to `spec.version`. Idempotent: data already there comes back as is. Data from a NEWER app version is left alone (never downgraded).
 * All or nothing: on any failure the original data is returned and `text` says so in plain words.
 */
export function migrateData(data: J, spec: Spec): Outcome {
  const from = versionOf(data), to = spec.version;
  if (from > to) return { ok: true, data, from, to, changed: false, newer: true };
  if (from === to) return { ok: true, data, from, to, changed: false };
  let at = from;
  try {
    let cur = clone(data);
    delete cur[BACKUP_KEY];
    const keep = isObj(data[BACKUP_KEY]) ? (data[BACKUP_KEY] as J) : { [VERSION_KEY]: from, data: clone({ ...data, [BACKUP_KEY]: undefined }) }; // the oldest unsynced copy wins
    for (let n = from + 1; n <= to; n++) {
      at = n;
      for (const s of spec.steps?.[String(n)] ?? []) cur = applyStep(cur, s);
    }
    return { ok: true, data: { ...cur, [VERSION_KEY]: to, [BACKUP_KEY]: keep }, from, to, changed: true };
  } catch (e) {
    return { ok: false, data, from, to, changed: false, text: `Updating your data to version ${at} didn't work, so it was left as it was: ${(e as Error).message}` };
  }
}

/** Data arrived from another device: migrate it the same way, but never go back to an older shape. */
export const migrateOnReceive = (incoming: J, spec: Spec): Outcome => migrateData(incoming, spec);

/** A sync finished well: the backup of the old shape is no longer needed. */
export function confirmSynced(data: J): J {
  if (!Object.hasOwn(data, BACKUP_KEY)) return data;
  const { [BACKUP_KEY]: _b, ...rest } = data;
  return rest;
}
/** The data as it was before the migrations that haven't synced yet (undo, or a person asking for it back). */
export const backupOf = (data: J): J | undefined => (isObj(data[BACKUP_KEY]) && isObj((data[BACKUP_KEY] as J).data) ? ((data[BACKUP_KEY] as J).data as J) : undefined);

/** The same steps as ADR 0066 adapter migrations: one per version, applied to each document (paths are inside the document). */
export function adapterMigrations(steps: Steps, name = "declared"): Migration[] {
  return Object.keys(steps).map(Number).filter((n) => n > 1 || n === 1).sort((a, b) => a - b).map((n) => ({
    from: n - 1, to: n, name: `${name}-${n}`,
    up: (doc: Doc) => steps[String(n)].reduce((d, s) => applyStep(d as J, s), doc as J) as Doc, // pure and idempotent; never drops (rename keeps a clash, split keeps filled targets)
  }));
}
