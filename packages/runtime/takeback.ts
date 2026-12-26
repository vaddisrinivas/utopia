import { isObj } from "@utopia/util/obj";

type Row = { id: string };
const equalJson = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const rows = (v: unknown): v is Row[] => Array.isArray(v) && v.every((r) => isObj(r) && typeof r.id === "string");
const empty = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);
/** Something the action changed was changed again since: what was there before has no place to go back to. */
class Changed extends Error {}

/** Whether a form field (never a row) that held something in `was` holds something else in `now`, and in `now` what `left` has. */
const lost = (was: unknown, now: unknown, left: unknown): boolean => (isObj(was) ? Object.keys(was).some((k) => lost(was[k], isObj(now) ? now[k] : undefined, isObj(left) ? left[k] : undefined)) : !rows(was) && !empty(was) && !equalJson(was, now) && equalJson(now, left));

/**
 * `now` without what an action did to it, when that can't be stored: `steps` are the data before and after each stretch of it, the last taken back first. Only its own changes go; what was typed,
 * added or removed meanwhile stays. It stops, and says so to `stays`, where something was changed again since (the row it added edited), or where a row would go whose text isn't back in the form
 * (the next entry is typed there): the entry would be lost, or be both in the list and in the form. All of `now` stays then, unless the action emptied a form after that: that text comes back.
 */
export function takeBack<T>(now: T, steps: [T, T][], stays?: () => void): T {
  let out = now;
  for (let i = steps.length - 1; i >= 0; i--) {
    const [was, did] = steps[i], took = { row: false };
    try {
      const next = back(out, did, was, took) as T;
      if (!took.row || !lost(was, next, next)) { out = next; continue; }
    } catch (e) { if (!(e instanceof Changed)) throw e; }
    stays?.();
    return steps.slice(i + 1).some(([w, d]) => lost(w, d, now)) ? out : now; // the action wiped it, to nothing or to the form's default
  }
  return out;
}
/** All of it goes back at once; the rows that go with it are noted too. */
function whole(did: unknown, was: unknown, took: { row: boolean }) {
  if (rows(did)) listBack(did, did, rows(was) ? was : [], took);
  return was;
}
/** `took.row`: a row it added or changed went back. */
function back(now: unknown, did: unknown, was: unknown, took: { row: boolean }): unknown {
  if (equalJson(did, was)) return now;
  if (equalJson(now, did) && !(isObj(did) && isObj(was))) return whole(did, was, took);
  if (rows(now) && rows(did) && rows(was)) return listBack(now, did, was, took);
  if (!isObj(now) || !isObj(did) || !isObj(was)) { if (empty(was)) return now; throw new Changed(); }
  const out: Record<string, unknown> = { ...now };
  for (const k of new Set([...Object.keys(did), ...Object.keys(was)])) {
    const v = back(now[k], did[k], was[k], took);
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}
/** A list of rows: one the action added goes, one it removed comes back, one it changed goes back cell by cell. */
function listBack(now: Row[], did: Row[], was: Row[], took: { row: boolean }): Row[] {
  const by = (l: Row[]) => new Map(l.map((r) => [r.id, r])), [N, D, W] = [by(now), by(did), by(was)];
  const left = now.flatMap((r) => {
    const d = D.get(r.id), w = W.get(r.id);
    if (d && !equalJson(d, w)) took.row = true;
    if (d && w) return [back(r, d, w, took) as Row];
    if (d && !equalJson(r, d)) throw new Changed();
    return d ? [] : [r];
  });
  was.forEach((r, i) => { if (!D.has(r.id) && !N.has(r.id)) left.splice(i, 0, r); });
  return left;
}
