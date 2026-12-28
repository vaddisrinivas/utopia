// What a formula reads, so that typing in a field works out only the formulas that read it (AppRuntime.show). Too much is harmless
// (it is worked out again), too little shows an old value: every word of a template counts, and an app's own functions count whole.
import { getAt, parsePointer, setAt } from "@utopia/a2ui";

const WHOLE = /"(recordErrors|fieldError|isValid|drafts|deleteImpact|itemHistory)"|(recordErrors|fieldError|isValid|drafts|deleteImpact|itemHistory)\(/; // these read lists by name

/** The places in the data a formula reads, or null when that can't be told from its text. */
export function inputsOf(formula: unknown, functions: Record<string, unknown> = {}): string[][] | null {
  let text = JSON.stringify(formula) ?? "";
  if (Object.keys(functions).some((name) => text.includes(name))) text += JSON.stringify(functions);
  if (WHOLE.test(text)) return null;
  const paths = new Set([...text.matchAll(/"@path":"([^"]+)"/g)].map((m) => m[1]));
  for (const [s] of text.matchAll(/"(?:[^"\\]|\\.)*\$\{(?:[^"\\]|\\.)*"/g)) for (const [word] of s.matchAll(/[^\s{}(),:"'\\]+/g)) paths.add(word);
  return [...paths].flatMap((p) => { const seg = parsePointer(p.startsWith("/") ? p : `/${p}`); return seg?.length ? [seg] : []; });
}

/** A formula in working order: its path, that path in parts, itself, what it reads. */
export type Computed = [path: string, seg: string[], expr: unknown, reads: string[][] | null];
type Row = Record<string, unknown>;
/** The place of the one row with this id; none, or more than one: nothing. */
const one = (rows: (Row | null)[], id: unknown) => { const [n, more] = id === undefined ? [] : rows.flatMap((r, i) => (r?.id === id ? [i] : [])); return more === undefined ? n : undefined; };
/**
 * A box ticked, or a card moved, in rows that a formula lists (sorted, filtered) goes to the stored row; else the list is worked out again and the change is gone. Only
 * where that row is certain: in the list the formula is given as its `list` (never another one it reads), by an id that one row has there and here, never by its place, and
 * for a field the stored row has the same value of. `lost`: a change has no such place, or is one of order alone. `own`: the app's own functions, which may take rows from anywhere.
 */
export function carry<T>(was: T, now: T, computed: readonly Computed[], own: Record<string, unknown> = {}): { data: T; lost: boolean } {
  const source = (expr: unknown, upTo: number): string[] | undefined => {
    const { "@path": path, "@call": name, args } = (expr ?? {}) as { "@path"?: string; "@call"?: string; args?: Row };
    if (name && name in own) return;
    if (name === "if" && args) { // one list or nothing: certain; one list or another: not
      const lists = [args.then, args.else].filter((e) => e && typeof e === "object" && !Array.isArray(e));
      return lists.length === 1 ? source(lists[0], upTo) : undefined;
    }
    if (path === undefined) return args?.list ? source(args.list, upTo) : undefined;
    const seg = parsePointer(path), k = computed.findIndex(([, s], i) => i < upTo && s.join("/") === seg?.join("/"));
    return k >= 0 ? source(computed[k][2], k) : seg?.length && !seg[0].startsWith("$") ? seg : undefined; // a formula over another's list: on to what that one lists; `$`: another app's rows, or Utopia's own
  };
  let data = now, lost = false;
  computed.forEach(([, seg, expr], k) => {
    const old = getAt(was, seg), next = getAt(now, seg);
    if (old === next || !Array.isArray(old) || !Array.isArray(next)) return;
    const at = source(expr, k), list = at && getAt(was, at), as = new Set<unknown>(old), rows = Array.isArray(list) ? list : [];
    const put = (row: Row | null) => {
      const [n, i, only] = [rows, old, next].map((all) => one(all, row?.id));
      if (n === undefined || i === undefined || only === undefined) return void (lost = true);
      for (const f of Object.keys({ ...old[i], ...row })) if (!Object.is(row![f], old[i][f])) { if (Object.is(rows[n][f], old[i][f])) data = setAt(data, [...at!, String(n), f], row![f]); else lost = true; }
    };
    const moved = next.filter((r) => !as.has(r));
    if (!moved.length || old.length !== next.length) lost = true; else moved.forEach(put);
  });
  return { data, lost };
}
