import { rev, revKnown } from "@utopia/spec/sign";
import { hash32 } from "@utopia/util/hash";
import { library } from "@utopia/util/libraryPort";
import { isObj } from "@utopia/util/obj";
import { ls, readJson, writeJson } from "@utopia/util/store";
import { DATA_VERSION, dataVersionOf, type UtopiaPackage } from "@utopia/runtime/package";
import shippedBefore from "./shippedBefore.json";

// Rides in the starters' own chunk (starters.ts), not in the start-up code.
const KEY = "utopia:shipped", KEPT = 8, REVS = "utopia:revs";
const taken = (): Record<string, string[]> => { const v = readJson<unknown>(KEY, {}); return isObj(v) ? (v as Record<string, string[]>) : {}; };
const met = new WeakSet<object>();
/** Each start compares every shipped app with the copy here by revision, and working one out converts and hashes the whole app (seconds for the six on a phone). The same text has the same revision: it is remembered by its text. */
function recall(all: UtopiaPackage[]) {
  const fresh = all.flatMap((p) => [p, library.get(p.utopia.id)]).filter((p): p is UtopiaPackage => !!p && !p.utopia.rev && !met.has(p));
  if (!ls() || !fresh.length) return;
  const was = readJson<Record<string, string>>(REVS, {}), next: Record<string, string> = isObj(was) ? { ...was } : {};
  for (const p of fresh) {
    const text = JSON.stringify(p), id = `${p.utopia.id}:`, k = `${id}${text.length}:${hash32(text)}`, known = typeof next[k] === "string" ? next[k] : undefined; // a damaged one is worked out again
    met.add(p);
    if (known) revKnown(p, known);
    Object.keys(next).filter((x) => x.startsWith(id) && x !== k).slice(0, -3).forEach((x) => delete next[x]);
    next[k] = known ?? rev(p);
  }
  if (JSON.stringify(next) !== JSON.stringify(was)) writeJson(REVS, next);
}
/** Whether the copy here is left alone, though it isn't this build's. */
function stays(have: UtopiaPackage, p: UtopiaPackage, kept: boolean) {
  const id = p.utopia.id, mine = dataVersionOf(have);
  if (mine > dataVersionOf(p)) return true;
  if ((shippedBefore as Record<string, string[]>)[id]?.includes(rev(have))) return false;
  return kept && (!mine || mine === dataVersionOf(p) || !(Number(library.data(id)?.[DATA_VERSION]) > mine)); // no number: up to 2.8.7 an edit could lose it, and the person's app goes on working
}
/**
 * The shipped apps as the start-up loop (src/app/_layout.tsx) should see them. That loop puts this build's copy over any other, so two builds on one device, or
 * on two synced ones, kept undoing each other's. An app this build has already brought here once is given as it stands instead, which the loop leaves alone.
 * Not so a copy an earlier release shipped (shippedBefore.json, by scripts/shipped-before.mts): a backup put back brings it, and nobody chose it. Nor one with a lower data
 * number than the data here has: it can't read that. A higher data number always stays. The rest is the person's own.
 */
export function asKept(all: UtopiaPackage[]): UtopiaPackage[] {
  recall(all);
  const was = taken();
  const now = all.map((p) => { const have = library.get(p.utopia.id); return have && rev(have) !== rev(p) && stays(have, p, !!was[p.utopia.id]?.includes?.(rev(p)) || !was[p.utopia.id]?.includes?.(rev(have))) ? have : p; }); // kept: brought once already, or not a copy brought here (edited)
  return now.some((p, i) => p !== all[i]) ? now : all;
}
/** After the loop: which shipped copies are here now, so none is brought twice. */
export function noteKept(all: UtopiaPackage[]) {
  if (!ls()) return;
  recall(all);
  const was = taken(), next = { ...was };
  for (const p of all) {
    const id = p.utopia.id, have = library.get(id), mine = rev(p), had = Array.isArray(was[id]) ? was[id] : [];
    if (have && rev(have) === mine && !had.includes(mine)) next[id] = [...had, mine].slice(-KEPT);
  }
  if (JSON.stringify(next) !== JSON.stringify(was)) writeJson(KEY, next);
}
