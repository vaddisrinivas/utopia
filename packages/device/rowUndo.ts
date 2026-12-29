// One Undo for a removed row, whatever app or action removed it: what a save took out of the app's lists goes back where it was, and what changed since stays.
import { isShut } from "@utopia/runtime/shut";
import { byId } from "@utopia/util/oplog";
import { toast } from "@utopia/util/toast";
import { library } from "./device";
import { isGameApp } from "@utopia/spec/gameEntry";
import { tell } from "@utopia/util/changes";
import { isObj } from "@utopia/util/obj";
import { same } from "@utopia/util/json";
import { UserError, w } from "@utopia/util/say";
import type { JsonObject } from "@utopia/a2ui";

const SCREEN = new Set(["view", "ui", "draft", "stats"]); // screen state, not the person's rows
type Row = Record<string, unknown> & { id: string };
const rowsOf = (d: JsonObject | undefined) => (Object.entries(d ?? {}) as [string, unknown][]).filter((e): e is [string, Row[]] => !e[0].startsWith("$") && !SCREEN.has(e[0]) && Array.isArray(e[1]) && e[1].every((r) => isObj(r) && typeof r.id === "string"));

/** `now` with the rows that left between `before` and `after` put back, and rows the removal changed along with them (a cleared link) as they were, unless edited since. */
export function withRemoved(now: JsonObject, before: JsonObject, after: JsonObject): JsonObject {
  const out: JsonObject = { ...now };
  for (const [k, was] of rowsOf(before)) {
    const left = new Map((Array.isArray(after[k]) ? after[k] as Row[] : []).map((r) => [r.id, r]));
    const list = [...(Array.isArray(out[k]) ? out[k] as Row[] : [])];
    if (!byId(was)) { // ids repeat, so they name no row: the whole list comes back if untouched since, else the rows that left join it
      const gone = (r: Row) => ![...list, ...(Array.isArray(after[k]) ? after[k] as Row[] : [])].some((x) => same(x, r));
      out[k] = (same(list, after[k]) ? was : [...list, ...was.filter(gone)]) as never;
      continue;
    }
    was.forEach((r, i) => {
      const at = list.findIndex((x) => x.id === r.id);
      if (at < 0) { if (!left.has(r.id)) list.splice(i, 0, r); } else if (left.has(r.id) && same(list[at], left.get(r.id))) list[at] = r;
    });
    out[k] = list as never;
  }
  return out;
}

/** Offers Undo when a save took rows out, and returns it, so the app's own note about it can carry it on. Not a removal: a row that moved to another list, a list rebuilt with new rows in it, or a game's move. */
export function offerUndo(id: string, before: JsonObject | undefined, after: JsonObject | undefined) {
  if (!before || !after || isGameApp(id)) return;
  // Judged per list: two lists may use one id, so a row still in another list has not moved there unless that list gained it.
  const count = (l: unknown) => { const n = new Map<string, number>(); for (const r of Array.isArray(l) ? l as Row[] : []) n.set(r.id, (n.get(r.id) ?? 0) + 1); return n; };
  const was = new Map(rowsOf(before).map(([k, l]) => [k, count(l)]));
  const moved = new Set(rowsOf(after).flatMap(([k, l]) => [...count(l)].filter(([x, n]) => n > (was.get(k)?.get(x) ?? 0)).map(([x]) => x)));
  const lost = ([k, l]: [string, Row[]]) => {
    const left = after[k];
    if (!Array.isArray(left)) return false;
    const had = was.get(k)!, has = count(left);
    return (left as Row[]).every((r) => had.has(r.id)) && l.some((r) => (has.get(r.id) ?? 0) < had.get(r.id)! && !moved.has(r.id));
  };
  if (!rowsOf(before).some(lost)) return;
  const back = () => {
    if (isShut(id)) throw new UserError("{name} is locked: unlock it first", { name: library.get(id)?.name ?? id });
    const now = library.data(id);
    if (now) library.save(id, withRemoved(now, before, after));
    tell();
  };
  toast(w("Removed"), back);
  return back;
}
