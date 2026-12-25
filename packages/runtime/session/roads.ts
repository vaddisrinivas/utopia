// The two roads an app's changes travel: the share it is in, and the person's own sync. Each cell keeps the time and the device it was made with on both. Passing a
// change on is no edit: stamped anew it would beat what is newer, and two people with two devices each would pass one row round for ever.
import { type Content, DEVICES, flatten, floorOf, ROWS, stampedAt, unflatten, without } from "./crdt";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { screenOf } from "./forms";
import { type Lib, type Slice, slice, within } from "./shared";
import { parseJson } from "@utopia/util/json";

/** Whether a cell is the app's own: its file, its data without this device's screen (`screen`: every form of it too, or a share that moves empties them on all of one's devices), its publisher. */
function ofApp(app: string, r: string, k: string, screen: ReadonlySet<string>): boolean {
  const [top, id = k, field = k] = parseJson<unknown[]>(r), deep = r.includes(",");
  return id === app && (top === "apps" || top === "signers" || (top === "data" && !(deep && typeof field === "string" && screen.has(field))));
}
/** The app's cells alone: no questions, marks of a compaction, or cells held back for a clock. `pkg`: the app, for its forms. `makers`: with the rows that say which devices made them, for `carry`. */
export const cellsOf = (c: Content, app: string, pkg: UtopiaPackage | null | undefined, makers = false): Content => { const screen = screenOf(pkg); return without(c, (t, r, k) => (t === ROWS ? !ofApp(app, r, k, screen) : !(makers && t === DEVICES))); };
/** Everything but the app's own cells: its half-filled forms stay, as `cellsOf` never brings any. */
export const withoutApp = (c: Content, app: string, pkg: UtopiaPackage | null | undefined): Content => { const screen = screenOf(pkg); return without(c, (t, r, k) => t === ROWS && ofApp(app, r, k, screen)); };
/**
 * The own store as this device keeps it: without what this round brought of `out` (apps, and the workspaces `ws` they are in). What it held already (`had`) was the person's own before, and stays.
 * Nothing is marked as deleted, and a round that finds its store short of the relay's takes everything in anew (sync.ts `trusted`), so no other device loses any of it. `on`: those workspaces that came with it.
 * `aside`: the managed apps. A question about one that isn't in the own store itself stays for device.ts `putAside`, which takes it out on the person's other devices as well.
 */
export function ownStore(c: Content, had: Content, { ws, ids }: { ws: string[]; ids: { has(id: string): boolean } }, top: string[], aside: Set<string>): { c: Content; on: Set<string> } {
  const asked = new Set<string>(), on = new Set<string>(), old = new Set<string>(), scan = (x: Content, f: (t: string, r: string, k: string, v: [unknown, string, number]) => void) => void without(x, (...a) => (f(...a), false));
  const own = new Set<string>(); scan(c, (t, r, k, [v]) => { if (t !== ROWS || v == null) return; const [part, id = k] = parseJson<string[]>(r); if (part === "apps") own.add(id); });
  scan(c, (t, r, k, [v]) => { const app = String(v); if (t === "k" && k === "a" && ids.has(app) && (own.has(app) || !aside.has(app))) asked.add(r); });
  const its = (t: string, r: string, k: string) => { if (t !== ROWS) return t === "k" && asked.has(r); const [part, id = k] = parseJson<string[]>(r); return part === "workspaces" ? ws.includes(id) : top.includes(part!) && ids.has(id); };
  scan(had, (t, r, k, v) => { if (its(t, r, k)) old.add(`${t}\0${r}\0${k}\0${v[1]}`); });
  return { on, c: without(c, (t, r, k, v) => { if (!its(t, r, k) || old.has(`${t}\0${r}\0${k}\0${v[1]}`)) return false; const [part, id = k] = t === ROWS ? (parseJson<string[]>(r)) : []; if (part === "workspaces" && v[0] != null) on.add(id); return true; }) };
}
/**
 * What the own sync last saw (`base`), after a share's round turned the app from `was` into `now`: what came that way isn't this person's edit there. A deletion whose
 * mark the share has already thrown away (no newer than its floor) is left to be noted as one, as nothing else would tell the own store, `held`.
 */
export function landedBase<T extends Lib>(base: T, app: string, was: Lib, now: Lib, held: Content, theirs: Content): T {
  const rowsOf = (x: Lib) => flatten(slice(x, app)), B = rowsOf(base), W = rowsOf(was), N = rowsOf(now), floor = floorOf(theirs), screen = screenOf(now.apps?.[app]);
  for (const r of new Set([...W.keys(), ...N.keys()])) for (const k of new Set([...Object.keys(W.get(r) ?? {}), ...Object.keys(N.get(r) ?? {})])) {
    const v = N.get(r)?.[k];
    if (r === "[]" || v === W.get(r)?.[k] || !ofApp(app, r, k, screen) || (v === undefined && stampedAt(held, r, k) <= floor)) continue;
    const { [k]: _, ...rest } = B.get(r) ?? {};
    B.set(r, v === undefined ? rest : { ...rest, [k]: v });
  }
  const next = unflatten(Object.fromEntries([...B].filter(([, cells]) => Object.keys(cells).length))) as Slice;
  return { ...within(base, app, next), order: base.order };
}
