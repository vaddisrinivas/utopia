import { deepEqual } from "@utopia/util/json";

/**
 * Takes one change (`before` → `after`) back out of `now`, and only where `now` still holds what that change left: anything edited since stays. A row or
 * object the change added goes only if nothing in it was edited. A row it removed or moved comes back only if it isn't staying somewhere else.
 */
export function undo(now: unknown, before: unknown, after: unknown): unknown {
  const stays = new Set<unknown>();
  staying(now, before, after, stays);
  return back(now, before, after, stays);
}
/** Ids of rows that sit in a list `before` didn't have them in, and that taking back won't drop. */
function staying(now: unknown, before: unknown, after: unknown, out: Set<unknown>): void {
  if (rows(now)) {
    const was = byId(before), left = byId(after);
    for (const r of now) {
      if (!was.has(r.id) && !(left.has(r.id) && deepEqual(r, left.get(r.id)))) out.add(r.id);
      staying(r, was.get(r.id), left.get(r.id), out);
    }
  } else if (plain(now)) for (const k of Object.keys(now)) staying(now[k], (before as Row | undefined)?.[k], (after as Row | undefined)?.[k], out);
}
function back(now: unknown, before: unknown, after: unknown, stays: Set<unknown>): unknown {
  if (deepEqual(before, after)) return now;
  if (rows(now) && rows(before ?? []) && rows(after ?? [])) {
    const was = byId(before), left = byId(after), has = new Set(now.map((r) => r.id));
    let out = now.map((r) => back(r, was.get(r.id), left.get(r.id), stays) as Row).filter((r) => r !== undefined);
    ((before ?? []) as Row[]).forEach((r, i) => { if (!left.has(r.id) && !has.has(r.id) && !stays.has(r.id)) out.splice(i, 0, r); });
    if (deepEqual(now, after)) out = [...((before ?? []) as Row[]).flatMap((r): Row[] => out.filter((o) => o.id === r.id)), ...out.filter((o) => !was.has(o.id))]; // untouched since: its old order too
    return before === undefined && !out.length ? undefined : out;
  }
  if (plain(now) && plain(before) && plain(after ?? {})) {
    const a = (after ?? {}) as Row;
    return Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(before)])].map((k) => [k, back(now[k], before[k], a[k], stays)]).filter(([, v]) => v !== undefined));
  }
  return deepEqual(now, after) ? before : now;
}
const byId = (v: unknown) => new Map((rows(v) ? v : []).map((r) => [r.id, r]));
type Row = Record<string, unknown>;
const plain = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const rows = (v: unknown): v is Row[] => Array.isArray(v) && v.every((r) => plain(r) && r.id !== undefined);
