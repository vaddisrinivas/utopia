// Merging one app into another (U085): the plan a mapping screen shows (what goes where, what clashes), then the merged data. Pure; the screen and the undo
// (library.keep before saving) are the shell's. The plan is plain data the person edits: change a list's `to`, a field's `to`, or set `skip`.
import { shapeOf, initialData, type UtopiaPackage } from "@utopia/runtime/package";

type Row = Record<string, unknown>;
const isObj = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);

type FieldMap = { from: string; to: string | null; type?: string; note?: string }; // to: null = left out
type ListMap = { from: string; to: string; fields: FieldMap[]; rows: number; skip?: boolean };
export type Plan = { lists: ListMap[]; actions: { from: string; to: string }[]; conflicts: string[] };

const listsOf = (p: UtopiaPackage) => Object.keys(initialData(p)).filter((k) => Array.isArray(initialData(p)[k]) || shapeOf(p, k));

/** What merging `b` into `a` would do. A list goes to the list of the same name (any case), else it is added; its fields go to fields of the same name, else they are added; clashes are listed, never silently resolved. */
export function planMerge(a: UtopiaPackage, b: UtopiaPackage, dataB: Row = initialData(b)): Plan {
  const mine = listsOf(a), conflicts: string[] = [], lists = listsOf(b).map((from): ListMap => {
    const to = mine.find((k) => k.toLowerCase() === from.toLowerCase()) ?? from, sb = shapeOf(b, from) ?? {}, sa = shapeOf(a, to) ?? {};
    if (!mine.includes(to) && (to in initialData(a))) conflicts.push(`${from}: ${to} is not a list in ${a.name}`);
    const fields = Object.keys(sb).map((f): FieldMap => {
      const t = Object.keys(sa).find((k) => k.toLowerCase() === f.toLowerCase());
      if (!t) return { from: f, to: f, type: sb[f], note: mine.includes(to) ? "added to the list" : undefined };
      if (sa[t] !== sb[f]) conflicts.push(`${from}.${f}: ${b.name} has ${sb[f]}, ${a.name} has ${sa[t]} in ${to}.${t}`);
      return { from: f, to: t, type: sb[f], note: sa[t] !== sb[f] ? `type differs (${sb[f]} → ${sa[t]})` : undefined };
    });
    return { from, to, fields, rows: Array.isArray(dataB[from]) ? (dataB[from] as unknown[]).length : 0 };
  });
  const names = Object.keys(a.utopia.actions ?? {}), actions = Object.keys(b.utopia.actions ?? {}).map((from) => ({ from, to: names.includes(from) ? `${b.utopia.id.replace(/-/g, "_")}_${from}` : from }));
  actions.filter((x) => x.from !== x.to).forEach((x) => conflicts.push(`action ${x.from}: ${a.name} already has one; it would be renamed ${x.to}`));
  return { lists, actions, conflicts };
}

/** The data of `a` with `b`'s rows added by the plan. A row with an id already there (same list) is the same row: its fields fill in the blanks and the rest stay. Returns the merged data and what happened. */
export function mergeData(plan: Plan, dataA: Row, dataB: Row): { data: Row; added: number; matched: number; dropped: string[] } {
  const data: Row = { ...dataA }, dropped: string[] = [];
  let added = 0, matched = 0;
  for (const l of plan.lists.filter((x) => !x.skip)) {
    const map = new Map(l.fields.filter((f) => f.to).map((f) => [f.from, f.to!])), have = Array.isArray(data[l.to]) ? [...(data[l.to] as unknown[])] : [];
    for (const r of (Array.isArray(dataB[l.from]) ? (dataB[l.from] as unknown[]) : []).filter(isObj)) {
      const row: Row = {};
      for (const [k, v] of Object.entries(r)) { if (k === "id" || k === "at") row[k] = v; else if (map.has(k)) row[map.get(k)!] = v; else if (!dropped.includes(`${l.from}.${k}`)) dropped.push(`${l.from}.${k}`); }
      const at = have.findIndex((x) => isObj(x) && x.id !== undefined && x.id === row.id);
      if (at >= 0) { have[at] = { ...row, ...(have[at] as Row) }; matched++; } else { have.push(row); added++; }
    }
    data[l.to] = have;
  }
  return { data, added, matched, dropped };
}
