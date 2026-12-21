// Config B (GEN3): the nearest verified catalog app, found by words (same tokens as shortlist.ts), turned back into an intent the model then edits.
// Pure: the caller passes the catalog (the eval reads apps/*.utopia.json); nothing here reads files or the hidden checklist.
import type { Intent } from "./intent";
import { tokens } from "./shortlist";
import type { UtopiaPackage } from "@utopia/runtime/package";

type Obj = Record<string, any>;
const words = (p: UtopiaPackage) => { const u = p.utopia as Obj; return tokens(`${p.name} ${p.description ?? ""} ${Object.entries(u.lists ?? {}).map(([l, f]) => `${l} ${Object.keys(f as Obj).join(" ")}`).join(" ")}`); };
/** The catalog app whose words overlap the request most (idf over the catalog); null when nothing overlaps. Apps with fewer than 2 lists only win if nothing else overlaps. */
export function nearest(request: string, all: UtopiaPackage[]): UtopiaPackage | null {
  const catalog = all.filter((p) => Object.keys((p.utopia as Obj).lists ?? {}).length);
  const docs = catalog.map((p) => new Set(words(p))), q = tokens(request), idf = (w: string) => Math.log(1 + docs.length / (1 + docs.filter((d) => d.has(w)).length));
  const score = catalog.map((p, i) => q.reduce((a, w) => a + (docs[i].has(w) ? idf(w) : 0), 0) * (Object.keys((p.utopia as Obj).lists ?? {}).length > 1 ? 1.3 : 1));
  const best = score.indexOf(Math.max(...score));
  return best >= 0 && score[best] > 0 ? catalog[best] : null;
}
const TYPES = new Set(["text", "longtext", "number", "choice", "bool", "date"]);
/** A catalog app as an intent: lists as entities (types the intent knows), relations, states, schedules and shares as they are. Rules and calcs are left for the model. */
export function appToIntent(p: UtopiaPackage): Intent | null {
  const u = p.utopia as Obj, model: Obj = u.model ?? {}, lists: Obj = u.lists ?? {};
  const rel = (l: string, f: string) => model[l]?.relations?.[f];
  const entities = Object.entries(lists).slice(0, 5).map(([key, fs]) => {
    const st = model[key]?.states?.field, fields = Object.entries(fs as Obj).filter(([f, t]) => TYPES.has(t as string) && f !== st && !rel(key, f)).slice(0, 8).map(([f, t]) => ({ key: f, label: f, type: t as never, options: [] as string[], unit: "" }));
    return { key, item: key.replace(/s$/, ""), fields: fields.length ? fields : [{ key: "name", label: "Name", type: "text" as const, options: [], unit: "" }], required: [...(model[key]?.required ?? [])].filter((f: string) => fields.some((x) => x.key === f)), unique: [], seed: [] as string[][] };
  });
  if (!entities.length) return null; // a singleton app has no list to start from
  return {
    id: u.id, name: p.name, icon: u.icon, color: u.color, category: u.category ?? "", desc: p.description ?? "", entities,
    relations: Object.keys(lists).flatMap((from) => Object.entries<Obj>(model[from]?.relations ?? {}).filter(([, r]) => lists[r.to]).map(([field, r]) => ({ from, field, to: r.to, onDelete: (["block", "cascade", "detach", "archive"].includes(r.onDelete) ? r.onDelete : "block") as "block" }))),
    rules: [],
    states: Object.keys(lists).flatMap((entity) => { const s = model[entity]?.states; return s ? [{ entity, field: s.field, start: s.start, moves: Object.entries<Obj>(s.moves ?? {}).flatMap(([from, to]) => Object.entries<string[]>(to).map(([t, needs]) => ({ from, to: t, needs }))) }] : []; }),
    schedules: [], shares: (u.shares ?? []).filter((s: string) => lists[s]), calcs: [], game: { kind: "", symbols: [], cols: 0, rounds: 0 },
  };
}
