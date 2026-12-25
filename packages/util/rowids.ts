// A list of records is merged row by row, so each row needs its own id. Where one repeats, this says which row gets which.
import { shortId } from "./id";
import { canon } from "./json";
import { isObj } from "./obj";
import { djb2xor } from "./strhash";

type Row = Record<string, unknown> & { id: string | number };
export const idList = (v: unknown): v is Row[] => Array.isArray(v) && v.length > 0 && v.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.id === "number"));
const body = ({ id: _, ...r }: Row) => canon(r);
/** How many fields two rows agree on. */
const alike = (a: Row, b: Row) => Object.keys(a).filter((k) => canon(a[k]) === canon(b[k])).length;

/**
 * `list` with no id twice (the same array when there is none). Against `before` (what was saved last), the row that had the id keeps it and a newcomer gets
 * a random one. With nothing to tell them apart (stored like that, or all new) every row of the group is named by what it holds, so two devices with the same
 * rows in any order name them alike; none keeps the plain id, and a reference to it points at no row rather than at a guessed one.
 */
export function repair(list: Row[], before: Row[] = []): Row[] {
  const seen = new Map<unknown, number[]>();
  list.forEach((r, i) => { const g = seen.get(r.id); if (g) g.push(i); else seen.set(r.id, [i]); });
  if (seen.size === list.length) return list;
  const out = [...list], taken = new Set<unknown>(seen.keys());
  const name = (i: number, id: string) => { let to = id, n = 2; while (taken.has(to)) to = `${id}~${n++}`; taken.add(to); out[i] = { ...list[i]!, id: to }; };
  for (const [id, at] of seen) {
    if (at.length < 2) continue;
    const had = before.filter((r) => r.id === id);
    if (had.length !== 1) { for (const i of at) name(i, `${id}~${djb2xor(body(list[i]!))}`); continue; }
    const was = had[0]!, keep = at.find((i) => body(list[i]!) === body(was)) ?? at.reduce((a, b) => (alike(list[b]!, was) > alike(list[a]!, was) ? b : a));
    for (const i of at) {
      if (i === keep) continue;
      const known = before.find((r) => !taken.has(r.id) && body(r) === body(list[i]!)); // a screen still showing the old ids saves again: the id given then
      if (known) { taken.add(known.id); out[i] = { ...list[i]!, id: known.id }; } else name(i, `${id}~${shortId(6)}`);
    }
  }
  return out;
}

/** Whether any list at any depth holds an id twice: what every save pays for, so it builds nothing it can do without. */
function twice(v: unknown): boolean {
  if (Array.isArray(v)) {
    const ids = v.length > 1 ? new Set<unknown>() : undefined;
    for (const x of v) {
      if (x === null || typeof x !== "object") continue;
      const id = (x as Row).id;
      if (ids && id !== undefined) { if (ids.has(id)) return true; ids.add(id); }
      if (twice(x)) return true;
    }
  } else if (v !== null && typeof v === "object") for (const k in v) if (twice((v as Record<string, unknown>)[k])) return true;
  return false;
}

/** `data` with every list at any depth repaired against the same list in `before`; the same object when nothing repeats. */
export const distinctRows = <T,>(data: T, before?: unknown): T => (twice(data) ? rebuild(data, before) : data);
/** The same for an app's data, except the parts named in `own` (calculated or this device's, never merged): there one record may stand several times, a repeating event once per day. */
export function distinctData<T extends Record<string, unknown>>(data: T, before: Record<string, unknown> | undefined, own: ReadonlySet<string>): T {
  const to = Object.entries(data).map(([k, v]) => [k, own.has(k) ? v : distinctRows(v, before?.[k])] as const);
  return to.some(([k, v]) => v !== data[k]) ? (Object.fromEntries(to) as T) : data;
}
function rebuild<T>(data: T, before?: unknown): T {
  if (Array.isArray(data)) {
    const was = idList(before) ? before : [], list = idList(data) ? repair(data, was) : data, by = new Map(was.map((r) => [r.id, r]));
    const out = list.map((x) => rebuild(x, isObj(x) ? by.get((x as Row).id) : undefined));
    return (list !== data || out.some((x, i) => x !== list[i]) ? out : data) as T;
  }
  if (!isObj(data)) return data;
  let out: Record<string, unknown> | undefined;
  for (const [k, v] of Object.entries(data)) {
    const to = rebuild(v, isObj(before) ? (before as Record<string, unknown>)[k] : undefined);
    if (to !== v) (out ??= { ...(data as Record<string, unknown>) })[k] = to;
  }
  return (out ?? data) as T;
}
