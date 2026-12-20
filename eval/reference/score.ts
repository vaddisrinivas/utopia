// Reference eval scorer: a generated app against the real app it was asked to re-make. Deterministic, no model, RN-free (runs under plain tsx and vitest).
import vocab from "../../packages/spec/vocabulary.json";
type Obj = Record<string, unknown>;
/** Action steps are single-key objects named by their op (packages/spec/language.yaml). */
const OPS = new Set(["set", "add", "remove", "patch", "toggle", "inc", "move", "reset", "go", "back", "if", "each", "toast", "ask", "native", "call", "script"]);
export type Facts = { screens: number; kinds: Set<string>; fields: Set<string>; ops: Set<string>; /** field name -> declared type; list names have none */ types: Map<string, string> };

/** lowercase, no separators, no trailing s: "Prep_Times" and "prepTime" meet. */
export const norm = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/s$/, "");
const GROUP = new Map<string, number>();
vocab.names.forEach((g, i) => [g.name, ...g.synonyms].forEach((w) => GROUP.set(norm(w), i)));
const KLASS: Record<string, string> = { text: "t", longtext: "t", choice: "t", id: "t", number: "n", date: "d", bool: "b" };
const typeOk = (a?: string, b?: string) => !a || !b || (KLASS[a] ?? a) === (KLASS[b] ?? b);
/** a target name is met by a got name when equal after norm, in one synonym group, or (list names) the same last word; types must be compatible. */
export const sameField = (t: string, ta: string | undefined, g: string, tb: string | undefined) => {
  if (!typeOk(ta, tb)) return false;
  const a = norm(t), b = norm(g), ga = GROUP.get(a), gb = GROUP.get(b);
  if (a === b || (ga !== undefined && ga === gb)) return true;
  return !ta && !tb && norm(t.split(/[\s_-]+/).pop() ?? t) === norm(g.split(/[\s_-]+/).pop() ?? g);
};

/** What an app is made of: screen count, component kinds, list and field names and action op kinds. */
export function facts(app: unknown): Facts {
  const a = (app ?? {}) as Obj, u = ((a.utopia ?? {}) as Obj), kinds = new Set<string>(), fields = new Set<string>(), ops = new Set<string>(), types = new Map<string, string>();
  let screens = 0;
  for (const m of (Array.isArray(a.messages) ? a.messages : []) as Obj[]) {
    const s = m?.createSurface as Obj | undefined;
    if (!s) continue;
    screens++;
    for (const c of (Array.isArray(s.components) ? s.components : []) as Obj[]) if (typeof c?.component === "string") kinds.add(c.component);
  }
  // The runtime shape (what generate() keeps, and upgrade() makes of a spec 2 app): lists {name: {field: type}}.
  for (const [list, def] of Object.entries((u.lists ?? {}) as Obj)) { fields.add(list); if (def && typeof def === "object") for (const [f, t] of Object.entries(def)) { fields.add(f); if (typeof t === "string") types.set(f, t); } }
  const walkOps = (n: unknown) => {
    if (Array.isArray(n)) n.forEach(walkOps);
    else if (n && typeof n === "object") { for (const [k, v] of Object.entries(n as Obj)) { if (OPS.has(k)) ops.add(k); walkOps(v); } }
  };
  walkOps(u.actions);
  return { screens, kinds, fields, ops, types };
}

const jaccard = (a: Set<string>, b: Set<string>) => (a.size + b.size === 0 ? 1 : [...a].filter((x) => b.has(x)).length / new Set([...a, ...b]).size);
const coveredFields = (t: Facts, g: Facts) => (t.fields.size === 0 ? 1 : [...t.fields].filter((x) => [...g.fields].some((y) => sameField(x, t.types.get(x), y, g.types.get(y)))).length / t.fields.size);
const covered = (target: Set<string>, got: Set<string>) => (target.size === 0 ? 1 : [...target].filter((x) => got.has(x)).length / target.size);

export type Similarity = { score: number; parts: { screens: number; kinds: number; fields: number; ops: number } };
/** 0-100: the mean of screen-count ratio, component-kind Jaccard, data-field coverage and action-op coverage (target side). */
export function similarity(target: unknown, got: unknown): Similarity {
  const t = facts(target), g = facts(got), hi = Math.max(t.screens, g.screens);
  const parts = { screens: hi === 0 ? 1 : Math.min(t.screens, g.screens) / hi, kinds: jaccard(t.kinds, g.kinds), fields: coveredFields(t, g), ops: covered(t.ops, g.ops) };
  return { score: Math.round((100 * (parts.screens + parts.kinds + parts.fields + parts.ops)) / 4), parts };
}
export const PASS_SCORE = 70;
