// Going back to a time: History keeps each app (file and data) just before it changes, so the state at a time is the oldest kept version from then on.
// A backup works the same way: both are a `Backup`, shown as what would change before anything is applied. Applying is restoreApp (backup.ts):
// the current state goes to History first, the restore is an ordinary save that syncs, and one tap in History undoes it. Conflicts are separate and stay.
import { mayOpen } from "@utopia/net/rules";
import type { JsonObject } from "@utopia/a2ui";
import { isSealed } from "@utopia/sync/applock";
import { restoreApp, setAside, type Backup } from "./backup";
import { library } from "./device";
import { ownData } from "@utopia/runtime/package";

/** The times History can take you back to, newest first (each app keeps its last 5 versions). */
export const moments = () => [...new Set(library.ids().flatMap((id) => library.history(id).map((k) => k.at)))].sort((a, b) => b - a);

/** One app's kept versions, newest first, as {at, why, data} (its own data only; a locked app's sealed versions are left out): mounted at /$apps/$history for `itemHistory`, one item's earlier states. */
export const versionsOf = (id: string) => library.history(id).filter((k) => k.data && !isSealed(k.data)).map((k) => ({ at: k.at, why: k.why, data: ownData(k.data as JsonObject) }));

/** Every app as it was at `t`: the version kept just after `t`. An app that hasn't changed since is left out (it is as it was). */
export function pointAt(t: number): Backup {
  const b: Backup = { utopia: "backup", v: 1, at: t, past: true, order: [], apps: {}, data: {}, grants: {}, pinned: [], folders: [] };
  for (const id of library.ids().filter(mayOpen)) {
    const k = library.history(id).filter((h) => h.at >= t).at(-1); // newest first: the last one is the oldest from t on
    if (!k) continue;
    b.order.push(id);
    b.apps[id] = k.pkg;
    if (k.data) b.data[id] = k.data as JsonObject;
  }
  return b;
}

export type Change = { id: string; name: string; added: string[]; removed: string[]; changed: string[] };
const ID = /^[0-9a-f]{12,}$/; // a row's own id, or the id of the row it belongs to: no name
const word = (x: unknown) => String(x && typeof x === "object" ? ([..."title name text".split(" ").map((k) => (x as Record<string, unknown>)[k]), ...Object.values(x)].find((v) => typeof v === "string" && v && !ID.test(v)) ?? JSON.stringify(x)) : x).slice(0, 40);
const key = (x: unknown) => (x && typeof x === "object" && "id" in x ? `#${String((x as { id: unknown }).id)}` : JSON.stringify(x));
const repeated = (l: unknown[]) => l.map(key).filter((k, i, all) => all.indexOf(k) !== i);
/** A list's rows by id. An id that repeats names no row: those go by what they hold, counted, so none hides another. */
const keyed = (l: unknown[], twice: Set<string>) => {
  const out = new Map<string, unknown>();
  for (const x of l) { let k = key(x); if (twice.has(k)) { const c = JSON.stringify(x); let n = 0; while (out.has((k = `${c}\n${n}`))) n++; } out.set(k, x); }
  return out;
};

/** What restoring `b` would do to each app, before anything is applied: list items it brings back (`added`), takes away (`removed`) and changes, and other values it changes. Locked apps are left out (they are restored whole). */
export function changesTo(b: Backup): Change[] {
  const out: Change[] = [];
  for (const [id, pkg] of Object.entries(b.apps).filter(([x]) => mayOpen(x) && !b.unsealed?.includes(x))) { // unsealed: its entries are not in it
    const then = (b.data[id] ?? {}) as JsonObject, now = (library.get(id) ? (library.data(id) ?? {}) : {}) as JsonObject;
    if (isSealed(then) || now.$locked) continue;
    const c: Change = { id, name: pkg.name, added: [], removed: [], changed: [] };
    for (const k of new Set([...Object.keys(then), ...Object.keys(now)])) {
      if (k.startsWith("$") || JSON.stringify(then[k]) === JSON.stringify(now[k])) continue;
      if (!Array.isArray(then[k]) || !Array.isArray(now[k] ?? [])) { c.changed.push(k); continue; }
      const a = then[k] as unknown[], z = (now[k] ?? []) as unknown[], twice = new Set([...repeated(a), ...repeated(z)]);
      const was = keyed(a, twice), is = keyed(z, twice);
      for (const [i, x] of was) if (!is.has(i)) c.added.push(word(x)); else if (JSON.stringify(x) !== JSON.stringify(is.get(i))) c.changed.push(word(x));
      for (const [i, x] of is) if (!was.has(i)) c.removed.push(word(x));
    }
    if (c.added.length + c.removed.length + c.changed.length) out.push(c);
  }
  return out;
}

/** Puts every app that would change back as it was in `b`. Each goes to History first. Returns how many apps changed. */
export function restoreAll(b: Backup): number {
  setAside(b);
  const ids = changesTo(b).map((c) => c.id);
  const no = ids.flatMap((id) => { try { restoreApp(b, id); return []; } catch (e) { return [e]; } }); // one that can't go back (no room, only read here) doesn't keep the others from it
  if (no.length) throw no[0];
  return ids.length;
}
